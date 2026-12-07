// Indicadores do setor de estágios (tela "Indicadores", separada do
// Acompanhamento). Cada aba calcula só os próprios dados.
//
// Filtros: curso (opcional) e período ('' = todos, 'AAAA' = ano, 'AAAA.1' =
// jan–jun, 'AAAA.2' = jul–dez). As visões do momento (hoje, filas, prazos,
// projeções) mostram a situação atual e não usam o período.
const { pool } = require('../../config/database');
const { PRAZO_BANCA_DIAS, intervaloDoPeriodo, fimDoPeriodoLetivo, cursoCurto } = require('./base');
const { abaHoje } = require('./hoje');
const { abaFluxo } = require('./fluxo');
const { abaRitmo } = require('./ritmo');
const { abaSupervisao } = require('./supervisao');
const { abaEmpresas } = require('./empresas');
const { abaResultados, PERGUNTAS_FAA } = require('./resultados');
const { TABELAS } = require('./exportacao');

const ABAS = [
    ['hoje', 'Hoje'], ['fluxo', 'Fluxo'], ['ritmo', 'Ritmo das horas'],
    ['supervisao', 'Supervisão'], ['empresas', 'Empresas'], ['resultados', 'Resultados'],
];
const CARREGADORES = { hoje: abaHoje, fluxo: abaFluxo, ritmo: abaRitmo, supervisao: abaSupervisao, empresas: abaEmpresas, resultados: abaResultados };

async function carregar(aba, filtros, banco = pool) {
    return CARREGADORES[aba](filtros, banco);
}

// Anos com atividades registradas, para o filtro de período.
async function periodosDisponiveis(banco = pool) {
    const { rows } = await banco.query(`
        SELECT DISTINCT EXTRACT(YEAR FROM data)::int AS ano FROM atividades
        UNION SELECT EXTRACT(YEAR FROM NOW())::int ORDER BY ano DESC`);
    return rows.flatMap(({ ano }) => [
        { valor: String(ano), rotulo: String(ano) },
        { valor: `${ano}.2`, rotulo: `${ano} · 2º semestre` },
        { valor: `${ano}.1`, rotulo: `${ano} · 1º semestre` },
    ]);
}

module.exports = {
    ABAS, TABELAS, PERGUNTAS_FAA, PRAZO_BANCA_DIAS, carregar, periodosDisponiveis, intervaloDoPeriodo, fimDoPeriodoLetivo, cursoCurto,
};
