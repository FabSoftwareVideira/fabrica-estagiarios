// O que a tela "Registrar atividade" já traz preenchido. São só sugestões: o estudante
// confere, muda o que quiser e salva.
const { agoraEmBrasilia, dataParaInput, dataLocalIso, formatarHora } = require('./datas');

const { turnosNaData } = require('../public/js/escala-atividade');

const DIAS_RECENTES = 14;
const DESCRICOES_RECENTES = 4;

function somarDias(iso, dias) {
    const [ano, mes, dia] = iso.split('-').map(Number);
    return dataLocalIso(new Date(ano, mes - 1, dia + dias));
}

// Horário da escala para o dia; null se o dia não está na escala ou já tem atividade.
function horarioSugerido(data, horariosTrabalho, atividades) {
    const turnos = turnosNaData(horariosTrabalho, data);
    const doDia = atividades.filter(a => dataParaInput(a.data) === data);
    const horario = turnos.find(t => !doDia.some(a => !a.hora_inicio || !a.hora_fim
        || (formatarHora(a.hora_inicio) < t.fim && formatarHora(a.hora_fim) > t.inicio)));
    return horario ? { hora_inicio: horario.inicio, hora_fim: horario.fim } : null;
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
        const [planejado] = turnosNaData(horariosTrabalho, dia);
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
