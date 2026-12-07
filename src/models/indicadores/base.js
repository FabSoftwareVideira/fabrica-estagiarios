// Base comum dos indicadores: filtros de período, cálculos e uma linha por estudante.
const { estagioStatus } = require('../../config/status');
const { JOIN_DESLIGAMENTO, CAMPOS_DESLIGAMENTO } = require('../alunos');

const PRAZO_BANCA_DIAS = 60;
const DIAS_VALIDACAO_ATRASADA = 7;
const SEMANAS_RITMO = 4;

const cursoCurto = (curso) => (curso
    ? curso.replace(/^Curso Técnico (de|em) /, '').replace(/ Integrado ao Ensino Médio$/, '')
    : 'Curso não informado');
const media = (valores) => {
    const v = valores.filter((n) => n !== null && n !== undefined && Number.isFinite(Number(n))).map(Number);
    return v.length ? v.reduce((s, n) => s + n, 0) / v.length : null;
};
const arred = (n, casas = 1) => (n === null || n === undefined ? null : Math.round(n * 10 ** casas) / 10 ** casas);
const diasEntre = (de, ate) => Math.round((new Date(`${ate}T12:00:00Z`) - new Date(`${de}T12:00:00Z`)) / 86400000);
const somarDias = (data, dias) => {
    const d = new Date(`${data}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
};
const semestreDe = (data) => `${data.slice(0, 4)}.${Number(data.slice(5, 7)) <= 6 ? 1 : 2}`;

// Período escolhido como intervalo [inicio, fim) de datas; null = sem limite.
function intervaloDoPeriodo(periodo) {
    const ano = /^(\d{4})(?:\.([12]))?$/.exec(String(periodo || ''));
    if (!ano) return { inicio: null, fim: null };
    const a = Number(ano[1]);
    if (!ano[2]) return { inicio: `${a}-01-01`, fim: `${a + 1}-01-01` };
    return ano[2] === '1' ? { inicio: `${a}-01-01`, fim: `${a}-07-01` } : { inicio: `${a}-07-01`, fim: `${a + 1}-01-01` };
}
const noPeriodo = (data, { inicio, fim }) => Boolean(data) && (!inicio || data >= inicio) && (!fim || data < fim);

// Fim do período letivo seguinte (30/06 ou 20/12), para a projeção de término.
function fimDoPeriodoLetivo(hoje) {
    const ano = hoje.slice(0, 4);
    if (hoje <= `${ano}-06-30`) return `${ano}-06-30`;
    if (hoje <= `${ano}-12-20`) return `${ano}-12-20`;
    return `${Number(ano) + 1}-06-30`;
}

async function hojeNoBrasil(banco) {
    const { rows } = await banco.query("SELECT TO_CHAR((NOW() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS hoje");
    return rows[0].hoje;
}

const DATA = (expr) => `TO_CHAR((${expr} AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD')`;

// Uma linha por estudante (inclusive arquivados) com tudo o que as abas usam.
async function listarBase(curso, banco) {
    const { rows } = await banco.query(`
        SELECT a.usuario_id, u.nome, u.ativo, a.curso, a.status, a.arquivado, a.empresa, a.carga_horaria,
               a.orientador_id, ori.nome AS orientador_nome, a.supervisor_id, sup.nome AS supervisor_nome,
               TO_CHAR(a.criado_em, 'YYYY-MM-DD') AS criado_em,
               TO_CHAR(a.encerrado_em, 'YYYY-MM-DD') AS encerrado_em,
               ${DATA('a.horas_cumpridas_em')} AS horas_cumpridas_em,
               FLOOR(EXTRACT(EPOCH FROM (NOW() - a.relatorio_atualizado_em)) / 86400)::int AS dias_sem_registro,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar), 0)::float AS horas_validadas,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'pendente' AND desligamento_id IS NULL), 0)::float AS horas_pendentes,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao <> 'invalidada'
                   AND desligamento_id IS NULL AND data >= CURRENT_DATE - ${SEMANAS_RITMO * 7}), 0)::float AS horas_recentes,
               (SELECT TO_CHAR(MIN(data), 'YYYY-MM-DD') FROM atividades WHERE aluno_id = a.usuario_id
                   AND status_validacao <> 'invalidada' AND (desligamento_id IS NULL OR contabilizar)) AS primeira_atividade,
               (SELECT TO_CHAR(MAX(data), 'YYYY-MM-DD') FROM atividades WHERE aluno_id = a.usuario_id AND desligamento_id IS NULL) AS ultima_atividade,
               b.situacao AS banca_situacao, TO_CHAR(b.data, 'YYYY-MM-DD') AS banca_data,
               TO_CHAR(l.enviado_em, 'YYYY-MM-DD') AS ultimo_lembrete,
               ${CAMPOS_DESLIGAMENTO}
        FROM alunos a
        JOIN usuarios u ON u.id = a.usuario_id
        LEFT JOIN usuarios ori ON ori.id = a.orientador_id
        LEFT JOIN usuarios sup ON sup.id = a.supervisor_id
        LEFT JOIN bancas b ON b.aluno_id = a.usuario_id
        LEFT JOIN lembretes_atividades l ON l.aluno_id = a.usuario_id
        ${JOIN_DESLIGAMENTO}
        WHERE ($1::text = '' OR a.curso = $1)
        ORDER BY u.nome`, [curso || '']);
    return rows.map((r) => ({ ...r, etapa: estagioStatus(r).chave, cursoCurto: cursoCurto(r.curso) }));
}

const ativos = (base) => base.filter((a) => a.ativo && !a.arquivado);
const aguardandoBanca = (a) => a.status === 'concluido' && !a.encerrado_em && !a.arquivado && a.ativo && a.banca_situacao !== 'realizada';

// Prazo de 60 dias para a banca, contado do término das horas.
function situacaoPrazo(a, hoje) {
    if (!a.horas_cumpridas_em) return null;
    const dias = diasEntre(a.horas_cumpridas_em, hoje);
    return { dias, restantes: PRAZO_BANCA_DIAS - dias, faixa: dias <= 30 ? '0-30' : (dias <= PRAZO_BANCA_DIAS ? '31-60' : 'vencido') };
}

// ── Supervisão: fila de validação por supervisor ────────────────────────
async function filaDeValidacao(curso, banco) {
    const { rows } = await banco.query(`
        SELECT s.id, s.nome, COUNT(at.id)::int AS atividades, COALESCE(SUM(at.horas), 0)::float AS horas,
               COUNT(DISTINCT a.usuario_id)::int AS estudantes,
               FLOOR(EXTRACT(EPOCH FROM (NOW() - MIN(at.criado_em))) / 86400)::int AS dias_mais_antiga
        FROM atividades at
        JOIN alunos a ON a.usuario_id = at.aluno_id
        JOIN usuarios s ON s.id = a.supervisor_id
        WHERE at.status_validacao = 'pendente' AND at.desligamento_id IS NULL
          AND NOT a.arquivado AND a.encerrado_em IS NULL
          AND ($1::text = '' OR a.curso = $1)
        GROUP BY s.id, s.nome
        ORDER BY dias_mais_antiga DESC, s.nome`, [curso || '']);
    return rows;
}

module.exports = {
    PRAZO_BANCA_DIAS, DIAS_VALIDACAO_ATRASADA, SEMANAS_RITMO, cursoCurto, media, arred, diasEntre, somarDias, semestreDe, intervaloDoPeriodo, noPeriodo, fimDoPeriodoLetivo, hojeNoBrasil, DATA, listarBase, ativos, aguardandoBanca, situacaoPrazo, filaDeValidacao,
};
