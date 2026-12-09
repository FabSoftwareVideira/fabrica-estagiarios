// O que a tela "Registrar atividade" já traz preenchido. São só sugestões: o estudante
// confere, muda o que quiser e salva.
const { agoraEmBrasilia, dataParaInput, dataLocalIso, formatarHora } = require('./datas');

const DIAS_RECENTES = 14;
const DESCRICOES_RECENTES = 4;

function somarDias(iso, dias) {
    const [ano, mes, dia] = iso.split('-').map(Number);
    return dataLocalIso(new Date(ano, mes - 1, dia + dias));
}

const diaDaSemana = (iso) => new Date(`${iso}T12:00:00`).getDay();

// Horário da escala para o dia; null se o dia não está na escala ou já tem atividade.
function horarioSugerido(data, horariosTrabalho, atividades) {
    const planejado = horariosTrabalho[String(diaDaSemana(data))];
    if (!planejado || atividades.some((a) => dataParaInput(a.data) === data)) return null;
    return { hora_inicio: planejado.inicio, hora_fim: planejado.fim };
}

// Próximo dia da escala depois do último registro, para quem registra a semana em
// sequência. Um dia em que a pessoa faltou não volta a ser sugerido depois que ela
// registra um dia posterior. Sem registro recente (férias, por exemplo), o mais novo.
function diaSugerido(horariosTrabalho, atividades, agora = agoraEmBrasilia()) {
    const hoje = dataLocalIso(agora);
    const ultimo = atividades.map((a) => dataParaInput(a.data)).sort().at(-1);
    // no primeiro registro não se sabe quando o estágio começou: só hoje pode ser sugerido
    const inicio = ultimo ? somarDias(hoje, 1 - DIAS_RECENTES) : hoje;
    const dias = [];
    for (let dia = inicio; dia <= hoje; dia = somarDias(dia, 1)) {
        const planejado = horariosTrabalho[String(diaDaSemana(dia))];
        const jaComecou = dia < hoje || (planejado && planejado.inicio <= formatarHora(agora.toTimeString()));
        if (planejado && jaComecou && (!ultimo || dia > ultimo)) dias.push(dia);
    }
    return (ultimo >= inicio ? dias[0] : dias.at(-1)) || '';
}

// Últimas descrições diferentes, sem as que o supervisor invalidou. As atividades chegam da mais nova para a mais antiga.
function descricoesRecentes(atividades) {
    const vistas = new Map();
    for (const { descricao, status_validacao: situacao } of atividades) {
        const texto = String(descricao || '').trim();
        const chave = texto.toLowerCase();
        if (texto && situacao !== 'invalidada' && !vistas.has(chave)) vistas.set(chave, texto);
    }
    return [...vistas.values()].slice(0, DESCRICOES_RECENTES);
}

module.exports = { diaSugerido, horarioSugerido, descricoesRecentes };
