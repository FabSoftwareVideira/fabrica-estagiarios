// Indicadores: cada aba calcula só os próprios dados.
const { CURSOS, ehCurso } = require('../../config/cursos');
const indicadoresModel = require('../../models/indicadores');
const { enviarCsv } = require('../../utils/respostas');

// ── Indicadores (administrador e setor de estágios) ──────────────────────
// Tela separada do Acompanhamento: cada aba calcula só os próprios dados.
function filtrosDosIndicadores(query) {
    const abas = indicadoresModel.ABAS.map(([chave]) => chave);
    return {
        aba: abas.includes(query.aba) ? query.aba : 'hoje',
        curso: ehCurso(query.curso) ? query.curso : '',
        periodo: /^\d{4}(?:\.[12])?$/.test(String(query.periodo || '')) ? query.periodo : '',
    };
}

async function mostrar(req, res) {
    const filtros = filtrosDosIndicadores(req.query);
    const [dados, periodos] = await Promise.all([
        indicadoresModel.carregar(filtros.aba, filtros),
        indicadoresModel.periodosDisponiveis(),
    ]);
    res.render('professor_indicadores', {
        dados, filtros, periodos, cursos: CURSOS, abas: indicadoresModel.ABAS,
        perguntasFaa: indicadoresModel.PERGUNTAS_FAA, prazoBanca: indicadoresModel.PRAZO_BANCA_DIAS,
    });
}

async function exportar(req, res) {
    const tabela = indicadoresModel.TABELAS[req.query.tabela];
    if (!Object.hasOwn(indicadoresModel.TABELAS, String(req.query.tabela)) || !tabela) return res.status(404).send('Planilha não encontrada.');
    const filtros = { ...filtrosDosIndicadores(req.query), aba: tabela.aba };
    const linhas = tabela.montar(await indicadoresModel.carregar(tabela.aba, filtros));
    const sufixo = [filtros.curso && indicadoresModel.cursoCurto(filtros.curso), filtros.periodo].filter(Boolean).join('-');
    const nome = `${req.query.tabela}${sufixo ? '-' + sufixo : ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9.-]+/g, '-');
    return enviarCsv(res, `indicadores-${nome}.csv`, linhas);
}

module.exports = { mostrar, exportar };
