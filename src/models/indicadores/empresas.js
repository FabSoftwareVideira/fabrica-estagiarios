// Empresas.
const { mediaFac } = require('../../utils/fac');
const { cursoCurto, media, arred, intervaloDoPeriodo, noPeriodo, listarBase } = require('./base');

// ── Empresas: ranking e desligamentos ──────────────────────────────────
async function abaEmpresas({ curso, periodo }, banco) {
    const intervalo = intervaloDoPeriodo(periodo);
    const chave = (nome) => String(nome || '').trim().toLowerCase();
    const base = (await listarBase(curso, banco)).filter((a) => a.empresa && (!intervalo.inicio || noPeriodo(a.primeira_atividade || a.criado_em, intervalo)));
    const { rows: desligamentos } = await banco.query(`
        SELECT d.id, d.aluno_id, u.nome, a.curso, d.empresa, d.motivo, TO_CHAR(d.desligado_em, 'YYYY-MM-DD') AS desligado_em,
               a.carga_horaria,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE desligamento_id = d.id AND status_validacao = 'validada'), 0)::float AS horas_validadas
        FROM desligamentos d JOIN alunos a ON a.usuario_id = d.aluno_id JOIN usuarios u ON u.id = d.aluno_id
        WHERE d.revertido_em IS NULL AND ($1::text = '' OR a.curso = $1)
          AND ($2::date IS NULL OR d.desligado_em >= $2::date) AND ($3::date IS NULL OR d.desligado_em < $3::date)
        ORDER BY d.desligado_em DESC`, [curso || '', intervalo.inicio, intervalo.fim]);
    const { rows: facs } = await banco.query(`
        SELECT f.empresa, f.notas FROM facs f JOIN alunos a ON a.usuario_id = f.aluno_id
        WHERE ($1::text = '' OR a.curso = $1)`, [curso || '']);

    const empresas = new Map();
    const empresa = (nome) => {
        const k = chave(nome);
        if (!empresas.has(k)) empresas.set(k, { nome: String(nome).trim(), estagiarios: 0, porCurso: {}, notasFac: [], desligamentos: 0 });
        return empresas.get(k);
    };
    base.forEach((a) => {
        const e = empresa(a.empresa);
        e.estagiarios += 1;
        e.porCurso[a.cursoCurto] = (e.porCurso[a.cursoCurto] || 0) + 1;
    });
    desligamentos.forEach((d) => { empresa(d.empresa).desligamentos += 1; });
    facs.forEach((f) => { if (empresas.has(chave(f.empresa))) empresas.get(chave(f.empresa)).notasFac.push(mediaFac(f.notas)); });

    const ranking = [...empresas.values()].map((e) => ({
        ...e,
        mediaFac: arred(media(e.notasFac), 1),
        taxaDesligamento: e.estagiarios + e.desligamentos ? Math.round((e.desligamentos / (e.estagiarios + e.desligamentos)) * 100) : 0,
    })).sort((x, y) => y.estagiarios - x.estagiarios || x.nome.localeCompare(y.nome, 'pt-BR'));

    return {
        ranking,
        maxEstagiarios: Math.max(1, ...ranking.map((e) => e.estagiarios)),
        desligamentos: desligamentos.map((d) => ({
            ...d, cursoCurto: cursoCurto(d.curso),
            percentualHoras: d.carga_horaria ? Math.min(100, Math.round((d.horas_validadas / d.carga_horaria) * 100)) : 0,
        })),
    };
}

module.exports = {
    abaEmpresas,
};
