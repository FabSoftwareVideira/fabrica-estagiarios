// Supervisão.
const { intervaloDoPeriodo, listarBase, ativos, filaDeValidacao } = require('./base');

// ── Supervisão: fila, tempo de resposta e carga de cada responsável ─────
async function abaSupervisao({ curso, periodo }, banco) {
    const intervalo = intervaloDoPeriodo(periodo);
    const fila = await filaDeValidacao(curso, banco);
    const respostaSql = (grupo, rotulo, agrupar) => banco.query(`
        SELECT ${grupo} AS chave, ${rotulo} AS nome, COUNT(*)::int AS avaliadas,
               ROUND(AVG(EXTRACT(EPOCH FROM (at.avaliado_em - at.criado_em)) / 86400)::numeric, 1)::float AS dias_medios,
               ROUND(MAX(EXTRACT(EPOCH FROM (at.avaliado_em - at.criado_em)) / 86400)::numeric, 0)::float AS dias_maximo
        FROM atividades at
        JOIN alunos a ON a.usuario_id = at.aluno_id
        LEFT JOIN usuarios s ON s.id = at.avaliado_por
        LEFT JOIN desligamentos d ON d.id = at.desligamento_id
        WHERE at.status_validacao IN ('validada', 'invalidada') AND at.avaliado_em IS NOT NULL
          AND ($1::text = '' OR a.curso = $1)
          AND ($2::date IS NULL OR at.avaliado_em >= $2::date) AND ($3::date IS NULL OR at.avaliado_em < $3::date)
        GROUP BY ${agrupar} HAVING ${grupo} IS NOT NULL
        ORDER BY dias_medios DESC`, [curso || '', intervalo.inicio, intervalo.fim]);
    const [{ rows: porSupervisor }, { rows: porEmpresa }] = await Promise.all([
        respostaSql('at.avaliado_por::text', 's.nome', '1, 2'),
        respostaSql("LOWER(TRIM(COALESCE(d.empresa, a.empresa)))", 'MIN(COALESCE(d.empresa, a.empresa))', '1'),
    ]);

    const base = ativos(await listarBase(curso, banco)).filter((a) => !a.encerrado_em);
    const carga = new Map();
    const somar = (id, nome, papel, etapa) => {
        if (!id) return;
        if (!carga.has(id)) carga.set(id, { id, nome, orientandos: 0, supervisionados: 0, andamento: 0, aguardandoBanca: 0 });
        const c = carga.get(id);
        c[papel] += 1;
        if (etapa === 'em_andamento') c.andamento += 1;
        if (etapa === 'aguardando_banca') c.aguardandoBanca += 1;
    };
    base.filter((a) => ['em_andamento', 'aguardando_banca'].includes(a.etapa)).forEach((a) => {
        somar(a.orientador_id, a.orientador_nome, 'orientandos', a.etapa);
        somar(a.supervisor_id, a.supervisor_nome, 'supervisionados', a.etapa);
    });
    const responsaveis = [...carga.values()].sort((x, y) => (y.orientandos + y.supervisionados) - (x.orientandos + x.supervisionados) || x.nome.localeCompare(y.nome, 'pt-BR'));
    return { fila, porSupervisor, porEmpresa, responsaveis, maxCarga: Math.max(1, ...responsaveis.map((r) => r.orientandos + r.supervisionados)) };
}

module.exports = {
    abaSupervisao,
};
