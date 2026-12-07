// Fluxo.
const { CURSOS } = require('../../config/cursos');
const { cursoCurto, media, arred, diasEntre, intervaloDoPeriodo, noPeriodo, hojeNoBrasil, listarBase, aguardandoBanca, situacaoPrazo } = require('./base');

// ── Fluxo: funil, tempo em cada etapa e prazo da banca ──────────────────
const ETAPAS_FUNIL = [
    ['cadastro', 'Cadastro', () => true],
    ['andamento', 'Estágio iniciado', (a) => a.status !== 'lista_espera' || Boolean(a.primeira_atividade) || Boolean(a.encerrado_em)],
    ['horas', 'Horas cumpridas', (a) => Boolean(a.horas_cumpridas_em) || Boolean(a.encerrado_em)],
    ['banca_marcada', 'Banca marcada', (a) => ['agendada', 'remarcada', 'realizada'].includes(a.banca_situacao) || Boolean(a.encerrado_em)],
    ['banca_realizada', 'Banca realizada', (a) => a.banca_situacao === 'realizada' || Boolean(a.encerrado_em)],
    ['encerrado', 'Encerrado', (a) => Boolean(a.encerrado_em)],
];

function funil(estudantes) {
    const total = estudantes.length;
    return ETAPAS_FUNIL.map(([chave, rotulo, passou]) => {
        const n = estudantes.filter(passou).length;
        return { chave, rotulo, n, percentual: total ? Math.round((n / total) * 100) : 0 };
    });
}

async function abaFluxo({ curso, periodo }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const intervalo = intervaloDoPeriodo(periodo);
    const base = (await listarBase(curso, banco)).filter((a) => a.ativo);
    const doPeriodo = base.filter((a) => !intervalo.inicio || noPeriodo(a.criado_em, intervalo));
    const cursos = (curso ? [curso] : CURSOS).map((c) => ({ curso: c, nome: cursoCurto(c), etapas: funil(doPeriodo.filter((a) => a.curso === c)) }));

    // tempo médio de cada etapa, entre quem cumpriu as horas no período
    const tempos = (curso ? [curso] : CURSOS).map((c) => {
        const grupo = base.filter((a) => a.curso === c && a.horas_cumpridas_em && (!intervalo.inicio || noPeriodo(a.horas_cumpridas_em, intervalo)));
        const inicioHoras = grupo.filter((a) => a.primeira_atividade).map((a) => diasEntre(a.primeira_atividade, a.horas_cumpridas_em));
        const horasBanca = grupo.filter((a) => a.banca_situacao === 'realizada' && a.banca_data).map((a) => diasEntre(a.horas_cumpridas_em, a.banca_data));
        const bancaEncerramento = grupo.filter((a) => a.encerrado_em && a.banca_data && a.banca_situacao === 'realizada').map((a) => diasEntre(a.banca_data, a.encerrado_em));
        return {
            curso: c, nome: cursoCurto(c), estudantes: grupo.length,
            etapas: [
                { rotulo: 'Início → horas cumpridas', dias: arred(media(inicioHoras), 0), n: inicioHoras.length },
                { rotulo: 'Horas cumpridas → banca', dias: arred(media(horasBanca), 0), n: horasBanca.length },
                { rotulo: 'Banca → encerramento', dias: arred(media(bancaEncerramento), 0), n: bancaEncerramento.length },
            ],
        };
    });

    const prazo = base.filter((a) => !a.arquivado && aguardandoBanca(a)).map((a) => ({ ...a, prazo: situacaoPrazo(a, hoje) }))
        .filter((a) => a.prazo).sort((x, y) => y.prazo.dias - x.prazo.dias);
    const faixas = [['0-30', 'Até 30 dias'], ['31-60', '31 a 60 dias'], ['vencido', 'Prazo vencido']]
        .map(([chave, rotulo]) => ({ chave, rotulo, estudantes: prazo.filter((a) => a.prazo.faixa === chave) }));
    return { funilGeral: funil(doPeriodo), cursos, tempos, faixas };
}

module.exports = {
    abaFluxo, ETAPAS_FUNIL,
};
