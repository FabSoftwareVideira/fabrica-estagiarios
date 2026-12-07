const { pool } = require('../config/database');

// Quem entra no resumo semanal. A tela de destinatários e o envio usam a mesma
// regra. Fica de fora quem já cumpriu a carga horária com horas validadas, quem foi
// desligado (volta à lista de espera), os arquivados e as contas desativadas.
// Espera os apelidos: aluno, estudante, supervisor e perfil_supervisor.
const CONDICAO_RESUMO = `aluno.arquivado = false
           AND aluno.status = 'em_andamento'
           AND aluno.encerrado_em IS NULL
           AND estudante.ativo = true
           AND supervisor.ativo = true
           AND perfil_supervisor.aprovado = true
           AND COALESCE((SELECT SUM(feita.horas) FROM atividades feita
                WHERE feita.aluno_id = aluno.usuario_id
                  AND feita.status_validacao = 'validada' AND feita.contabilizar), 0) < aluno.carga_horaria`;

async function buscarConfiguracao() {
    const { rows } = await pool.query(
        `SELECT habilitado, dia_semana, TO_CHAR(horario, 'HH24:MI') AS horario,
                ultimo_envio_semana, atualizado_em
         FROM configuracoes_relatorio_semanal
         WHERE id = 1`
    );
    return rows[0] || null;
}

async function salvarConfiguracao({ habilitado, diaSemana, horario }) {
    const { rows } = await pool.query(
        `UPDATE configuracoes_relatorio_semanal
         SET habilitado = $1,
             dia_semana = $2,
             horario = $3::time,
             atualizado_em = NOW()
         WHERE id = 1
         RETURNING habilitado, dia_semana, TO_CHAR(horario, 'HH24:MI') AS horario,
                   ultimo_envio_semana, atualizado_em`,
        [habilitado, diaSemana, horario]
    );
    return rows[0] || null;
}

async function listarDestinatarios() {
    const { rows } = await pool.query(
        `SELECT supervisor.id, supervisor.nome, supervisor.email,
                perfil_supervisor.receber_relatorio_semanal,
                COUNT(aluno.usuario_id)::int AS quantidade_alunos
         FROM alunos aluno
         JOIN usuarios estudante ON estudante.id = aluno.usuario_id
         JOIN usuarios supervisor ON supervisor.id = aluno.supervisor_id
         JOIN professores perfil_supervisor ON perfil_supervisor.usuario_id = supervisor.id
         WHERE ${CONDICAO_RESUMO}
         GROUP BY supervisor.id, supervisor.nome, supervisor.email,
                  perfil_supervisor.receber_relatorio_semanal
         ORDER BY supervisor.nome ASC`
    );
    return rows;
}

module.exports = { CONDICAO_RESUMO, buscarConfiguracao, salvarConfiguracao, listarDestinatarios };
