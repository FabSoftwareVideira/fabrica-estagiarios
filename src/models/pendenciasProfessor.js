// Situação de cada estudante do professor (orientando ou supervisionado, inclusive
// do supervisor externo), numa consulta só, para o painel calcular as pendências
// (src/utils/pendenciasProfessor.js) e para a tela Fichas (src/utils/fichasProfessor.js).
// Entram os estágios em curso e os encerrados; arquivados e desligados ficam de fora.
const { pool } = require('../config/database');

async function listarSituacoes(professorId) {
    const { rows } = await pool.query(
        `SELECT a.usuario_id, u.nome, a.matricula, a.empresa, a.status, a.encerrado_em, a.ata_sipac_em, a.ata_publicada_em, a.ata_publicada_referencia, a.horas_cumpridas_em,
                a.relatorio_atualizado_em, a.carga_horaria, a.orientador_id, a.supervisor_id,
                COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar), 0) AS horas_realizadas,
                COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'pendente' AND desligamento_id IS NULL), 0) AS horas_pendentes,
                (SELECT MIN(criado_em) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'pendente' AND desligamento_id IS NULL) AS pendente_desde,
                EXISTS (SELECT 1 FROM facs WHERE aluno_id = a.usuario_id) AS tem_fac,
                EXISTS (SELECT 1 FROM faas WHERE aluno_id = a.usuario_id) AS tem_faa,
                EXISTS (SELECT 1 FROM fapos WHERE aluno_id = a.usuario_id) AS tem_fapo,
                EXISTS (SELECT 1 FROM fares WHERE aluno_id = a.usuario_id) AS tem_fare,
                r.situacao AS relatorio_situacao, r.enviado_em AS relatorio_enviado_em, r.avaliado_em AS relatorio_avaliado_em,
                b.situacao AS banca_situacao, b.data AS banca_data, b.hora_inicio AS banca_hora,
                fa.resultado
         FROM alunos a
         JOIN usuarios u ON u.id = a.usuario_id
         LEFT JOIN relatorios r ON r.aluno_id = a.usuario_id AND r.versao_estagio = a.versao_estagio
         LEFT JOIN bancas b ON b.aluno_id = a.usuario_id
         LEFT JOIN fares fa ON fa.aluno_id = a.usuario_id
         WHERE (a.orientador_id = $1 OR a.supervisor_id = $1)
           AND NOT a.arquivado AND u.ativo
           AND a.status IN ('em_andamento', 'concluido')
         ORDER BY u.nome`,
        [professorId]
    );
    return rows;
}

module.exports = { listarSituacoes };
