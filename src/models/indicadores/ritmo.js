// Ritmo das horas.
const { SEMANAS_RITMO, arred, somarDias, intervaloDoPeriodo, fimDoPeriodoLetivo, hojeNoBrasil, listarBase, ativos } = require('./base');

// ── Ritmo: projeção de término, mapa de calor e quem está sem registrar ──
async function abaRitmo({ curso, periodo }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const fimLetivo = fimDoPeriodoLetivo(hoje);
    const base = ativos(await listarBase(curso, banco));
    const andamento = base.filter((a) => a.etapa === 'em_andamento');

    const projecao = andamento.map((a) => {
        const registradas = a.horas_validadas + a.horas_pendentes;
        const restante = Math.max(0, a.carga_horaria - registradas);
        const ritmo = a.horas_recentes / SEMANAS_RITMO; // horas por semana
        const previsao = ritmo > 0 ? somarDias(hoje, Math.ceil((restante / ritmo) * 7)) : null;
        return {
            ...a, registradas, restante, ritmo: arred(ritmo, 1), previsao,
            alerta: !previsao ? 'sem_ritmo' : (previsao > fimLetivo ? 'atrasa' : null),
        };
    }).sort((x, y) => (x.alerta === 'sem_ritmo' ? -1 : 0) - (y.alerta === 'sem_ritmo' ? -1 : 0)
        || String(y.previsao || '').localeCompare(String(x.previsao || '')));

    // mapa de calor: horas registradas por dia (até 53 semanas)
    const intervalo = intervaloDoPeriodo(periodo);
    const fimMapa = intervalo.fim && intervalo.fim <= hoje ? somarDias(intervalo.fim, -1) : hoje;
    const inicioMapa = intervalo.inicio && intervalo.inicio > somarDias(fimMapa, -370) ? intervalo.inicio : somarDias(fimMapa, -364);
    const { rows: dias } = await banco.query(`
        SELECT TO_CHAR(at.data, 'YYYY-MM-DD') AS data, SUM(at.horas)::float AS horas, COUNT(DISTINCT at.aluno_id)::int AS estudantes
        FROM atividades at JOIN alunos a ON a.usuario_id = at.aluno_id
        WHERE at.status_validacao <> 'invalidada' AND at.data BETWEEN $2::date AND $3::date
          AND ($1::text = '' OR a.curso = $1)
        GROUP BY at.data`, [curso || '', inicioMapa, fimMapa]);
    const porDia = Object.fromEntries(dias.map((d) => [d.data, d]));
    const maximo = Math.max(1, ...dias.map((d) => d.horas));
    // começa no domingo da semana do início, para alinhar as colunas
    const primeiro = new Date(`${inicioMapa}T12:00:00Z`);
    const inicioGrade = somarDias(inicioMapa, -primeiro.getUTCDay());
    const semanas = [];
    for (let d = inicioGrade, i = 0; d <= fimMapa; d = somarDias(d, 1), i += 1) {
        if (i % 7 === 0) semanas.push([]);
        const registro = porDia[d];
        semanas[semanas.length - 1].push({
            data: d, fora: d < inicioMapa, horas: registro ? registro.horas : 0, estudantes: registro ? registro.estudantes : 0,
            nivel: registro ? Math.min(4, Math.ceil((registro.horas / maximo) * 4)) : 0,
        });
    }

    const semRegistro = andamento.filter((a) => a.dias_sem_registro > 0)
        .sort((x, y) => y.dias_sem_registro - x.dias_sem_registro);
    return { hoje, fimLetivo, projecao, mapa: { semanas, inicio: inicioMapa, fim: fimMapa, totalHoras: dias.reduce((s, d) => s + d.horas, 0) }, semRegistro };
}

module.exports = {
    abaRitmo,
};
