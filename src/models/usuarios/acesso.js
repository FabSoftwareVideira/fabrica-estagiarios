// Conta da própria pessoa: login, sessão, perfil e preferências.
const { pool } = require('../../config/database');

async function buscarPorEmail(email) {
    const { rows } = await pool.query('SELECT * FROM usuarios WHERE LOWER(email) = LOWER($1)', [email]);
    return rows[0] || null;
}

async function buscarPorGoogleId(googleId) {
    const { rows } = await pool.query('SELECT * FROM usuarios WHERE google_id = $1', [googleId]);
    return rows[0] || null;
}

async function buscarPorId(id) {
    const { rows } = await pool.query('SELECT * FROM usuarios WHERE id = $1', [id]);
    return rows[0] || null;
}

async function buscarAcessoPorId(id) {
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, u.tipo, u.ativo,
                p.cargo, p.aprovado AS supervisor_aprovado, u.avatar_emoji, u.tour_versao,
                p.papel_servidor, p.papel_orientador, p.papel_supervisor
         FROM usuarios u
         LEFT JOIN professores p ON p.usuario_id = u.id
         WHERE u.id = $1`,
        [id]
    );
    return rows[0] || null;
}

async function criar({ nome, email, tipo, githubId, googleId, avatarUrl, nomeConfirmado = false }) {
    const { rows } = await pool.query(
        `INSERT INTO usuarios (nome, email, tipo, github_id, google_id, avatar_url, nome_confirmado)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [nome, email, tipo, githubId, googleId, avatarUrl, nomeConfirmado]
    );
    return rows[0];
}

async function vincularGoogleId(usuarioId, googleId, avatarUrl) {
    const { rows } = await pool.query(
        `UPDATE usuarios SET google_id = $2, avatar_url = $3
         WHERE id = $1 AND google_id IS NULL
         RETURNING *`,
        [usuarioId, googleId, avatarUrl]
    );
    return rows[0] || null;
}

// o GitHub às vezes só devolve o primeiro nome (ou o "login") no perfil,
// então pedimos confirmação/edição do nome completo no primeiro acesso —
// tanto pra aluno (junto da matrícula) quanto pra professor (tela própria)
async function confirmarNome(usuarioId, nome) {
    const { rows } = await pool.query(
        `UPDATE usuarios SET nome = $2, nome_confirmado = true WHERE id = $1 RETURNING *`,
        [usuarioId, nome]
    );
    return rows[0];
}

async function atualizarPerfil(usuarioId, nome) {
    const { rows } = await pool.query(
        `UPDATE usuarios SET nome = $2, nome_confirmado = true WHERE id = $1 RETURNING *`,
        [usuarioId, nome]
    );
    return rows[0];
}

// Preferências de e-mail escolhidas no perfil (o resumo semanal fica em professores).
async function definirPreferenciasEmail(usuarioId, { bancas, lembretes }) {
    await pool.query(
        'UPDATE usuarios SET receber_email_bancas = $2, receber_lembretes_atividades = $3 WHERE id = $1',
        [usuarioId, Boolean(bancas), Boolean(lembretes)]
    );
}

async function atualizarAvatar(usuarioId, avatarEmoji) {
    const { rows } = await pool.query(
        `UPDATE usuarios SET avatar_emoji = $2 WHERE id = $1 RETURNING *`,
        [usuarioId, avatarEmoji]
    );
    return rows[0];
}

// Tour guiado visto (ou pulado) até esta versão; nunca volta para trás.
async function marcarTourVisto(id, versao) {
    await pool.query('UPDATE usuarios SET tour_versao = GREATEST(tour_versao, $2) WHERE id = $1', [id, versao]);
}

module.exports = {
    marcarTourVisto,
    buscarPorEmail, buscarPorGoogleId, buscarPorId, buscarAcessoPorId, criar, vincularGoogleId, confirmarNome, atualizarPerfil, atualizarAvatar, definirPreferenciasEmail,
};
