// Conquistas e previsão de término mostradas no painel do estudante. Tudo é
// calculado na hora, a partir das horas e atividades: nada é gravado.
const { dataParaInput, dataLocalIso } = require('./datas');

const DIA = 24 * 60 * 60 * 1000;
const JANELA = 56; // o ritmo considera as últimas 8 semanas
const MINIMO_DIAS = 14; // antes disso, a estimativa varia demais
const MINIMO_ATIVIDADES = 3;
const LIMITE_DIAS = 730; // ritmo tão baixo que a data não ajudaria

const MARCOS = [
    { parte: 0.25, nome: '25%', mensagem: 'Você já cumpriu um quarto das horas.' },
    { parte: 0.5, nome: '50%', mensagem: 'Você passou da metade do estágio.' },
    { parte: 0.75, nome: '75%', mensagem: 'Falta só um quarto das horas, ou menos.' },
    { parte: 1, nome: 'Horas completas', mensagem: 'Parabéns, você completou as horas do estágio!' },
];

// Os percentuais contam só as horas validadas pelo supervisor.
function conquistas({ horasRealizadas, cargaHoraria, atividades }) {
    const marcos = [
        { nome: 'Primeira atividade', mensagem: 'Você começou: a primeira atividade está registrada.', feito: horasRealizadas > 0 || atividades.length > 0 },
        ...MARCOS.map(({ parte, nome, mensagem }) => ({ nome, mensagem, feito: cargaHoraria > 0 && horasRealizadas >= cargaHoraria * parte })),
    ];
    const ultima = marcos.findLast((marco) => marco.feito);
    return { marcos, mensagem: ultima ? ultima.mensagem : null };
}

// dias do calendário em UTC, para o horário de verão não mudar a conta
const numeroDoDia = (iso) => Date.parse(`${iso}T00:00:00Z`) / DIA;

// "20 de março" (com o ano, se for outro) no ritmo das últimas semanas; null quando
// ainda não dá para estimar ou quando o que foi registrado já completa as horas.
function previsaoTermino({ horasRealizadas, horasPendentes, cargaHoraria, atividades }, hojeIso = dataLocalIso()) {
    const faltam = cargaHoraria - horasRealizadas - horasPendentes;
    const hoje = numeroDoDia(hojeIso);
    const registros = atividades.filter((a) => a.status_validacao !== 'invalidada')
        .map((a) => ({ dia: numeroDoDia(dataParaInput(a.data)), horas: Number(a.horas) }))
        .filter((a) => a.dia <= hoje);
    if (faltam <= 0 || registros.length < MINIMO_ATIVIDADES) return null;

    const dias = hoje - Math.min(...registros.map((a) => a.dia)) + 1;
    if (dias < MINIMO_DIAS) return null;
    const periodo = Math.min(dias, JANELA);
    const horas = registros.filter((a) => a.dia > hoje - periodo).reduce((soma, a) => soma + a.horas, 0);
    const restantes = Math.ceil((faltam * periodo) / horas);
    if (!(restantes <= LIMITE_DIAS)) return null;

    const termino = new Date((hoje + restantes) * DIA);
    const outroAno = termino.getUTCFullYear() !== Number(hojeIso.slice(0, 4));
    return termino.toLocaleDateString('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long', ...(outroAno && { year: 'numeric' }) });
}

module.exports = { conquistas, previsaoTermino };
