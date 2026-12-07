// Hoje: o que pede ação do setor de estágios.
const { DIAS_VALIDACAO_ATRASADA, hojeNoBrasil, listarBase, ativos, aguardandoBanca, situacaoPrazo, filaDeValidacao } = require('./base');

async function abaHoje({ curso }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const base = ativos(await listarBase(curso, banco));
    const { rows: bancas } = await banco.query(`
        SELECT b.aluno_id, u.nome, TO_CHAR(b.data, 'YYYY-MM-DD') AS data, TO_CHAR(b.hora_inicio, 'HH24:MI') AS hora,
               b.sala, o.nome AS orientador_nome
        FROM bancas b JOIN alunos a ON a.usuario_id = b.aluno_id JOIN usuarios u ON u.id = b.aluno_id
        JOIN usuarios o ON o.id = b.orientador_id
        WHERE b.situacao IN ('agendada', 'remarcada') AND b.data BETWEEN $2::date AND $2::date + 7
          AND ($1::text = '' OR a.curso = $1)
        ORDER BY b.data, b.hora_inicio`, [curso || '', hoje]);
    const prazos = base.filter(aguardandoBanca).map((a) => ({ ...a, prazo: situacaoPrazo(a, hoje) }))
        .filter((a) => a.prazo && a.prazo.dias >= 45).sort((x, y) => y.prazo.dias - x.prazo.dias);
    const fila = await filaDeValidacao(curso, banco);
    return {
        hoje,
        cadastros: base.filter((a) => a.etapa === 'lista_espera'),
        bancas,
        prazosVencendo: prazos.filter((a) => a.prazo.restantes >= 0),
        prazosVencidos: prazos.filter((a) => a.prazo.restantes < 0),
        supervisoresAtrasados: fila.filter((s) => s.dias_mais_antiga > DIAS_VALIDACAO_ATRASADA),
    };
}

module.exports = {
    abaHoje,
};
