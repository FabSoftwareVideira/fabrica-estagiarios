// Rascunhos do fluxo "Incluir estágio".
// - Rascunhos do setor de estágios: aluno_id nulo.
// - Solicitações dos estudantes: aluno_id preenchido. Só aparecem para o setor
//   depois de enviadas (enviado_em).
const { pool } = require('../config/database');

// Rascunhos do setor, com o nome do estagiário: o escolhido na lista de espera ou o digitado.
async function listar() {
    const { rows } = await pool.query(
        `SELECT r.id, r.dados, r.atualizado_em,
                COALESCE(NULLIF(u.nome, ''), NULLIF(r.dados->>'nome', '')) AS estagiario,
                autor.nome AS atualizado_por_nome
         FROM estagios_rascunhos r
         LEFT JOIN usuarios u ON r.dados->>'modo' = 'existente'
              AND u.id = CASE WHEN r.dados->>'aluno_id' ~ '^[0-9]+$' THEN (r.dados->>'aluno_id')::int END
         LEFT JOIN usuarios autor ON autor.id = r.atualizado_por
         WHERE r.aluno_id IS NULL
         ORDER BY r.atualizado_em DESC`
    );
    return rows;
}

const SOLICITACOES = `FROM estagios_rascunhos r
         JOIN alunos a ON a.usuario_id = r.aluno_id
         JOIN usuarios u ON u.id = a.usuario_id
         WHERE r.enviado_em IS NOT NULL AND a.status = 'lista_espera' AND NOT a.arquivado AND u.ativo`;

// Solicitações enviadas pelos estudantes que ainda aguardam aprovação: todas
// (setor de estágios) ou só as que indicam um orientador.
async function listarSolicitacoes({ orientadorId = null } = {}) {
    const { rows } = await pool.query(
        `SELECT r.id, r.dados, r.enviado_em, r.atualizado_em, r.aluno_id, u.nome AS estagiario, a.curso,
                (SELECT nome FROM concedentes WHERE id = CASE WHEN r.dados->>'concedente_id' ~ '^[0-9]+$'
                    THEN (r.dados->>'concedente_id')::int END) AS concedente,
                COALESCE((SELECT nome FROM usuarios WHERE id::text = r.dados->>'orientador_id'), NULLIF(r.dados->>'orientador_nome', '')) AS orientador
         ${SOLICITACOES} AND ($1::text IS NULL OR r.dados->>'orientador_id' = $1)
         ORDER BY r.enviado_em`,
        [orientadorId ? String(orientadorId) : null]
    );
    return rows;
}

async function contarSolicitacoes() {
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS total ${SOLICITACOES}`);
    return rows[0] ? rows[0].total : 0;
}

// O que o setor enxerga: os próprios rascunhos e as solicitações já enviadas.
// O rascunho que o estudante ainda não enviou é só dele.
const DO_SETOR = '(aluno_id IS NULL OR enviado_em IS NOT NULL)';

async function buscarDoSetor(id) {
    const { rows } = await pool.query(`SELECT * FROM estagios_rascunhos WHERE id = $1 AND ${DO_SETOR}`, [id]);
    return rows[0] || null;
}

async function buscarDoAluno(alunoId) {
    const { rows } = await pool.query('SELECT * FROM estagios_rascunhos WHERE aluno_id = $1', [alunoId]);
    return rows[0] || null;
}

// Cria (sem id) ou atualiza um rascunho. Devolve o id, ou null se o rascunho não existe mais.
async function salvar(id, usuarioId, dados) {
    if (id) {
        const { rows } = await pool.query(
            `UPDATE estagios_rascunhos SET dados = $2::jsonb, atualizado_por = $3, atualizado_em = NOW()
             WHERE id = $1 AND ${DO_SETOR} RETURNING id`,
            [id, JSON.stringify(dados), usuarioId]
        );
        return rows[0] ? rows[0].id : null;
    }
    const { rows } = await pool.query(
        `INSERT INTO estagios_rascunhos (dados, criado_por, atualizado_por) VALUES ($1::jsonb, $2, $2) RETURNING id`,
        [JSON.stringify(dados), usuarioId]
    );
    return rows[0].id;
}

// Solicitação do estudante: uma por estudante. "enviar" a deixa visível para o setor;
// salvar como rascunho só é possível enquanto ela não foi enviada.
async function salvarDoAluno(alunoId, dados, enviar, dadosAcademicos = null) {
    const atualizarAluno = dadosAcademicos ? `WITH estudante AS (
        UPDATE alunos SET matricula = $4, curso = $5
        WHERE usuario_id = $1 AND status = 'lista_espera' AND NOT arquivado AND versao_estagio = $6
        RETURNING usuario_id
    )` : '';
    const parametros = [alunoId, JSON.stringify(dados), Boolean(enviar)];
    if (dadosAcademicos) parametros.push(dadosAcademicos.matricula, dadosAcademicos.curso, dadosAcademicos.versaoEstagio);
    const { rows } = await pool.query(
        `${atualizarAluno}
         INSERT INTO estagios_rascunhos (dados, criado_por, atualizado_por, aluno_id, enviado_em)
         SELECT $2::jsonb, $1::integer, $1::integer, $1::integer, CASE WHEN $3 THEN NOW() END ${dadosAcademicos ? 'FROM estudante WHERE true' : ''}
         ON CONFLICT (aluno_id) WHERE aluno_id IS NOT NULL DO UPDATE SET
             dados = EXCLUDED.dados, atualizado_por = $1, atualizado_em = NOW(),
             enviado_em = CASE WHEN $3 THEN NOW() ELSE estagios_rascunhos.enviado_em END
         RETURNING id, enviado_em`,
        parametros
    );
    return rows[0];
}

async function excluir(id) {
    const { rowCount } = await pool.query(`DELETE FROM estagios_rascunhos WHERE id = $1 AND ${DO_SETOR}`, [id]);
    return rowCount > 0;
}

// O estágio do estudante foi definido (por qualquer caminho): a solicitação deixa de valer.
async function excluirDoAluno(alunoId) {
    await pool.query('DELETE FROM estagios_rascunhos WHERE aluno_id = $1', [alunoId]);
}

// Estudantes que se cadastraram e ainda aguardam a definição do estágio.
async function listarEstudantesEmEspera() {
    const { rows } = await pool.query(
        `SELECT a.usuario_id AS id, u.nome, u.email, a.curso, a.matricula
         FROM alunos a JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.status = 'lista_espera' AND a.arquivado = false AND u.ativo = true
         ORDER BY u.nome`
    );
    return rows;
}

module.exports = {
    listar, listarSolicitacoes, contarSolicitacoes, buscarDoSetor, buscarDoAluno, salvar, salvarDoAluno, excluir, excluirDoAluno, listarEstudantesEmEspera,
};
