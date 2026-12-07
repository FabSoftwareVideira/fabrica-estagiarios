// Primeiro cadastro do estudante. Entrar com o Google não cria conta: ela nasce
// junto com a solicitação de estágio, quando o formulário completo é enviado.
const { pool } = require('../config/database');

const DIAS_DO_RASCUNHO = 180;

async function buscarRascunho(email) {
    const { rows } = await pool.query('SELECT dados FROM cadastros_rascunhos WHERE email = $1', [email]);
    return rows[0] ? rows[0].dados : null;
}

async function salvarRascunho(email, dados) {
    // rascunhos abandonados não ficam guardados para sempre
    await pool.query(`DELETE FROM cadastros_rascunhos WHERE atualizado_em < NOW() - INTERVAL '${DIAS_DO_RASCUNHO} days'`);
    await pool.query(
        `INSERT INTO cadastros_rascunhos (email, dados) VALUES ($1, $2::jsonb)
         ON CONFLICT (email) DO UPDATE SET dados = EXCLUDED.dados, atualizado_em = NOW()`,
        [email, JSON.stringify(dados)]
    );
}

// Cria a conta, o cadastro de estudante (lista de espera) e a solicitação já
// enviada, tudo ou nada. usuarioId: conta antiga, de quando entrar já criava a
// conta, que nunca concluiu o cadastro.
async function concluir({ usuarioId, email, googleId, avatarUrl, nome, matricula, curso, dados }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows } = usuarioId
            ? await client.query('UPDATE usuarios SET nome = $2, nome_confirmado = true WHERE id = $1 RETURNING *', [usuarioId, nome])
            : await client.query(
                `INSERT INTO usuarios (nome, email, tipo, google_id, avatar_url, nome_confirmado)
                 VALUES ($1, $2, 'aluno', $3, $4, true) RETURNING *`,
                [nome, email, googleId, avatarUrl]);
        const usuario = rows[0];
        await client.query('INSERT INTO alunos (usuario_id, matricula, curso) VALUES ($1, $2, $3)', [usuario.id, matricula, curso]);
        await client.query(
            `INSERT INTO estagios_rascunhos (dados, criado_por, atualizado_por, aluno_id, enviado_em)
             VALUES ($2::jsonb, $1, $1, $1, NOW())`,
            [usuario.id, JSON.stringify({ ...dados, modo: 'existente', aluno_id: String(usuario.id) })]);
        await client.query('DELETE FROM cadastros_rascunhos WHERE email = $1', [email]);
        await client.query('COMMIT');
        return usuario;
    } catch (erro) {
        await client.query('ROLLBACK');
        throw erro;
    } finally {
        client.release();
    }
}

module.exports = { buscarRascunho, salvarRascunho, concluir };
