// "Falar a atividade": o Whisper transcreve o áudio e o Ollama separa o horário e a
// descrição; o dia sai de regras fixas (utils/diaFalado.js). Os dois rodam no servidor do campus (ver ia/docker-compose.yml). O áudio
// e a transcrição não são gravados: a tela só preenche o formulário para conferência.
const { dataLocalIso } = require('../utils/datas');
const { diaFalado } = require('../utils/diaFalado');

const LIMITE_DESCRICAO = 140;
const ESPERA_WHISPER = 120_000;
const ESPERA_CARREGAR = 300_000;
const ESPERA_OLLAMA = 45_000; // a fila é dividida com o fabrica-planos
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const enderecos = () => ({
    whisper: (process.env.WHISPER_URL || '').replace(/\/+$/, ''),
    ollama: (process.env.OLLAMA_URL || '').replace(/\/+$/, ''),
});

// Sem os dois endereços, o botão não aparece e o formulário segue como sempre.
const vozAtiva = () => Object.values(enderecos()).every(Boolean);

async function transcrever(audio, tipo) {
    const corpo = new FormData();
    corpo.append('audio_file', new Blob([audio], { type: tipo }), 'fala');
    const resposta = await fetch(`${enderecos().whisper}/asr?task=transcribe&language=pt&vad_filter=true&output=json`, {
        method: 'POST', body: corpo, signal: AbortSignal.timeout(ESPERA_WHISPER),
    });
    if (!resposta.ok) throw new Error(`Whisper respondeu ${resposta.status}`);
    // a API devolve o JSON como texto
    return String(JSON.parse(await resposta.text()).text || '').replace(/\s+/g, ' ').trim();
}

const MODELO = () => ({
    model: process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    // mesmo contexto do fabrica-planos: um valor diferente faria o Ollama recarregar o modelo a cada troca
    num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192,
});

function conversar(pedido, options = {}, espera = ESPERA_OLLAMA) {
    const { model, num_ctx } = MODELO();
    return fetch(`${enderecos().ollama}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: false, options: { num_ctx, ...options }, ...pedido }),
        signal: AbortSignal.timeout(espera),
    });
}

function montarPedido(texto, escala) {
    const planejados = Object.entries(escala).map(([dia, h]) => `${SEMANA[dia]}, ${h.inicio} às ${h.fim}`).join('; ');
    return {
        format: {
            type: 'object',
            properties: {
                hora_inicio: { type: 'string' },
                hora_fim: { type: 'string' },
                descricao: { type: 'string' },
            },
            required: ['hora_inicio', 'hora_fim', 'descricao'],
        },
        messages: [
            {
                role: 'system',
                content: `Você organiza em campos o que um estagiário contou sobre um dia de estágio. Use só o que ele disse e não acrescente nada.
- hora_inicio e hora_fim: entrada e saída em HH:MM, de 00:00 a 23:59. "Meio-dia" é 12:00, "duas da tarde" é 14:00. Se não disse o horário de entrada e o de saída, use "" nos dois.
- descricao: só as tarefas, em português, em uma frase de até 120 caracteres, sem dia, sem horário e sem "eu". Mantenha as quantidades e os nomes ditos. Exemplo: "Formatação de três computadores e troca de cabo de rede."
${planejados ? `Horário habitual, só para saber se é manhã ou tarde: ${planejados}.` : ''}`,
            },
            { role: 'user', content: texto },
        ],
    };
}

function cortar(texto) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
    if (limpo.length <= LIMITE_DESCRICAO) return limpo;
    return `${limpo.slice(0, LIMITE_DESCRICAO - 1).replace(/\s+\S*$/, '')}…`;
}

// A IA às vezes completa o que não foi dito: só vale o horário quando a fala tem
// entrada e saída ("das três máquinas" não é horário).
const NUMERO = '(?:\\d{1,2}|uma|duas|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|meio[- ]dia)';
const CITA_HORARIO = new RegExp(`(?<![\\p{L}])(?:das?|às|ao|até(?: às| as| o)?|desde(?: as)?) ${NUMERO}(?![\\p{L}])|\\d{1,2}(?::\\d{2}|h)`, 'giu');
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

async function interpretar(texto, { hoje = dataLocalIso(), escala = {} } = {}) {
    const dia = diaFalado(texto, hoje);
    const horariosCitados = (texto.match(CITA_HORARIO) || []).length;
    let campos = {};
    try {
        const resposta = await conversar(montarPedido(texto, escala), { temperature: 0, num_predict: 200 });
        if (!resposta.ok) throw new Error(`Ollama respondeu ${resposta.status}`);
        campos = JSON.parse((await resposta.json()).message.content);
    } catch (erro) {
        // IA ocupada ou fora do ar: pelo menos a fala vira a descrição
        console.error('[voz] interpretação:', erro.message);
    }
    const { hora_inicio, hora_fim } = campos;
    const horarioValido = horariosCitados >= 2 && HORA.test(hora_inicio) && HORA.test(hora_fim) && hora_inicio < hora_fim;
    return {
        data: dia.data,
        hora_inicio: horarioValido ? hora_inicio : '',
        hora_fim: horarioValido ? hora_fim : '',
        descricao: cortar(campos.descricao) || cortar(texto),
        // foi dito, mas não deu para entender: a tela pede para a pessoa preencher
        conferir: [dia.citou && !dia.data && 'dia', (horariosCitados >= 2 || /(^|\s)às /i.test(texto)) && !horarioValido && 'horario'].filter(Boolean),
    };
}

// O Ollama descarrega o modelo quando fica parado: ele já vai carregando durante a
// transcrição. A espera é longa porque desistir no meio cancela o carregamento.
let carregando = null;
function carregarModelo() {
    carregando ||= conversar({ messages: [] }, {}, ESPERA_CARREGAR)
        .then((resposta) => resposta.text())
        .catch(() => {})
        .finally(() => { carregando = null; });
}

async function preencherPelaFala(audio, tipo, opcoes) {
    carregarModelo();
    const texto = await transcrever(audio, tipo);
    return texto ? { texto, ...await interpretar(texto, opcoes) } : { texto };
}

module.exports = { vozAtiva, preencherPelaFala, interpretar };
