// Clientes, conexões, códigos e tokens do OAuth do servidor MCP (ver
// db/migrations/043_mcp_oauth.sql). Códigos e tokens saem daqui em texto uma
// única vez; no banco fica só o hash.
const crypto = require('crypto');
const { pool } = require('../config/database');

const MINUTOS_CODIGO = 5;
const SEGUNDOS_ACESSO = 60 * 60; // 1 hora
const DIAS_RENOVACAO = 30;

const hash = (valor) => crypto.createHash('sha256').update(String(valor)).digest('hex');
const novoSegredo = () => crypto.randomBytes(32).toString('base64url');

// ── Clientes (registro dinâmico) ─────────────────────────────────────────
function paraCliente(linha) {
    if (!linha) return undefined;
    return {
        ...linha.metadados,
        client_id: linha.client_id,
        ...(linha.client_secret ? { client_secret: linha.client_secret } : {}),
        ...(linha.client_secret_expires_at != null ? { client_secret_expires_at: Number(linha.client_secret_expires_at) } : {}),
        client_id_issued_at: Number(linha.client_id_issued_at),
    };
}

async function buscarCliente(clientId) {
    const { rows } = await pool.query('SELECT * FROM mcp_clientes WHERE client_id = $1', [String(clientId).slice(0, 64)]);
    return paraCliente(rows[0]);
}

async function registrarCliente(cliente) {
    const clientId = crypto.randomUUID();
    const emitidoEm = Math.floor(Date.now() / 1000);
    const { client_secret: segredo, client_secret_expires_at: expiraEm, client_id: _id, client_id_issued_at: _em, ...metadados } = cliente;
    const { rows } = await pool.query(
        `INSERT INTO mcp_clientes (client_id, client_secret, client_secret_expires_at, client_id_issued_at, metadados)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [clientId, segredo || null, expiraEm ?? null, emitidoEm, JSON.stringify(metadados)]
    );
    return paraCliente(rows[0]);
}

// ── Autorização ──────────────────────────────────────────────────────────
// A pessoa autorizou: abre a conexão e devolve o código para o assistente.
async function autorizar({ clientId, usuarioId, escopos, recurso, codeChallenge, redirectUri }) {
    const { rows } = await pool.query(
        `INSERT INTO mcp_conexoes (client_id, usuario_id, escopos, recurso) VALUES ($1, $2, $3, $4) RETURNING id`,
        [clientId, usuarioId, escopos.join(' '), recurso || null]
    );
    const codigo = novoSegredo();
    await pool.query(
        `INSERT INTO mcp_codigos (codigo_hash, conexao_id, code_challenge, redirect_uri, expira_em)
         VALUES ($1, $2, $3, $4, NOW() + make_interval(mins => $5))`,
        [hash(codigo), rows[0].id, codeChallenge, redirectUri, MINUTOS_CODIGO]
    );
    return codigo;
}

// Um código usado de novo indica vazamento: a conexão que ele abriu é revogada.
async function revogarSeReutilizado(codigo) {
    await pool.query(
        `UPDATE mcp_conexoes SET revogada_em = NOW()
         WHERE revogada_em IS NULL AND id = (SELECT conexao_id FROM mcp_codigos WHERE codigo_hash = $1 AND usado_em IS NOT NULL)`,
        [hash(codigo)]
    );
}

// Código ainda válido deste cliente (para o SDK conferir o PKCE, antes da troca).
async function buscarCodigo(clientId, codigo) {
    const { rows } = await pool.query(
        `SELECT c.*, x.client_id, x.usuario_id, x.escopos, x.recurso
         FROM mcp_codigos c JOIN mcp_conexoes x ON x.id = c.conexao_id
         WHERE c.codigo_hash = $1 AND x.client_id = $2 AND x.revogada_em IS NULL
           AND c.usado_em IS NULL AND c.expira_em > NOW()`,
        [hash(codigo), clientId]
    );
    if (!rows[0]) await revogarSeReutilizado(codigo);
    return rows[0] || null;
}

// Gasta o código (uso único).
async function gastarCodigo(clientId, codigo) {
    const { rows } = await pool.query(
        `UPDATE mcp_codigos c SET usado_em = NOW()
         FROM mcp_conexoes x
         WHERE c.codigo_hash = $1 AND x.id = c.conexao_id AND x.client_id = $2 AND x.revogada_em IS NULL
           AND c.usado_em IS NULL AND c.expira_em > NOW()
         RETURNING c.conexao_id, c.redirect_uri, x.escopos, x.recurso`,
        [hash(codigo), clientId]
    );
    if (!rows[0]) await revogarSeReutilizado(codigo);
    return rows[0] || null;
}

// ── Tokens ───────────────────────────────────────────────────────────────
async function emitirTokens(conexaoId, escopos) {
    const acesso = novoSegredo();
    const renovacao = novoSegredo();
    await pool.query(
        `INSERT INTO mcp_tokens (token_hash, conexao_id, tipo, expira_em) VALUES
           ($1, $3, 'acesso', NOW() + make_interval(secs => $4)),
           ($2, $3, 'renovacao', NOW() + make_interval(days => $5))`,
        [hash(acesso), hash(renovacao), conexaoId, SEGUNDOS_ACESSO, DIAS_RENOVACAO]
    );
    return {
        access_token: acesso,
        token_type: 'Bearer',
        expires_in: SEGUNDOS_ACESSO,
        refresh_token: renovacao,
        scope: escopos,
    };
}

// Troca o token de renovação por um par novo. Reapresentar um token já trocado
// indica vazamento: a conexão inteira é revogada.
async function renovar(clientId, renovacao) {
    const { rows } = await pool.query(
        `UPDATE mcp_tokens t SET usado_em = NOW()
         FROM mcp_conexoes x
         WHERE t.token_hash = $1 AND t.tipo = 'renovacao' AND x.id = t.conexao_id AND x.client_id = $2
           AND x.revogada_em IS NULL AND t.usado_em IS NULL AND t.expira_em > NOW()
         RETURNING t.conexao_id, x.escopos`,
        [hash(renovacao), clientId]
    );
    if (!rows[0]) {
        await pool.query(
            `UPDATE mcp_conexoes SET revogada_em = NOW()
             WHERE revogada_em IS NULL AND id = (SELECT conexao_id FROM mcp_tokens WHERE token_hash = $1 AND tipo = 'renovacao' AND usado_em IS NOT NULL)`,
            [hash(renovacao)]
        );
        return null;
    }
    return emitirTokens(rows[0].conexao_id, rows[0].escopos);
}

// Token de acesso válido, com a conexão e a pessoa. Marca o último uso.
async function verificarAcesso(token) {
    const { rows } = await pool.query(
        `UPDATE mcp_conexoes x SET ultimo_uso_em = NOW()
         FROM mcp_tokens t
         WHERE t.token_hash = $1 AND t.tipo = 'acesso' AND t.expira_em > NOW()
           AND x.id = t.conexao_id AND x.revogada_em IS NULL
         RETURNING x.id AS conexao_id, x.client_id, x.usuario_id, x.escopos, x.recurso,
                   EXTRACT(EPOCH FROM t.expira_em)::BIGINT AS expira_em`,
        [hash(token)]
    );
    return rows[0] || null;
}

// Revogação pelo próprio assistente (RFC 7009): derruba a conexão do token.
async function revogarPorToken(clientId, token) {
    await pool.query(
        `UPDATE mcp_conexoes x SET revogada_em = NOW()
         FROM mcp_tokens t
         WHERE t.token_hash = $1 AND x.id = t.conexao_id AND x.client_id = $2 AND x.revogada_em IS NULL`,
        [hash(token), clientId]
    );
}

// ── Tela "Assistentes conectados" ────────────────────────────────────────
// Uma linha por conexão em uso: as que nunca trocaram o código não aparecem.
async function listarConexoes(usuarioId) {
    const { rows } = await pool.query(
        `SELECT x.id, x.criada_em, x.ultimo_uso_em, x.escopos, c.metadados->>'client_name' AS nome_cliente,
                c.metadados->>'client_uri' AS site_cliente
         FROM mcp_conexoes x JOIN mcp_clientes c ON c.client_id = x.client_id
         WHERE x.usuario_id = $1 AND x.revogada_em IS NULL
           AND EXISTS (SELECT 1 FROM mcp_tokens t WHERE t.conexao_id = x.id AND t.expira_em > NOW())
         ORDER BY COALESCE(x.ultimo_uso_em, x.criada_em) DESC`,
        [usuarioId]
    );
    return rows;
}

async function revogarConexao(usuarioId, conexaoId) {
    const { rowCount } = await pool.query(
        'UPDATE mcp_conexoes SET revogada_em = NOW() WHERE id = $1 AND usuario_id = $2 AND revogada_em IS NULL RETURNING id',
        [conexaoId, usuarioId]
    );
    return rowCount > 0;
}

// ── Registro das consultas da equipe ─────────────────────────────────────
async function registrarConsulta({ usuarioId, conexaoId, ferramenta, alunoId = null, quantidade = null }) {
    await pool.query(
        'INSERT INTO mcp_consultas (usuario_id, conexao_id, ferramenta, aluno_id, quantidade) VALUES ($1, $2, $3, $4, $5)',
        [usuarioId, conexaoId || null, ferramenta, alunoId, quantidade]
    );
}

async function listarConsultas({ limite = 200 } = {}) {
    const { rows } = await pool.query(
        `SELECT q.id, q.ferramenta, q.quantidade, q.criada_em, q.aluno_id,
                quem.nome AS usuario_nome, quem.email AS usuario_email, est.nome AS aluno_nome,
                c.metadados->>'client_name' AS nome_cliente
         FROM mcp_consultas q
         JOIN usuarios quem ON quem.id = q.usuario_id
         LEFT JOIN usuarios est ON est.id = q.aluno_id
         LEFT JOIN mcp_conexoes x ON x.id = q.conexao_id
         LEFT JOIN mcp_clientes c ON c.client_id = x.client_id
         ORDER BY q.criada_em DESC, q.id DESC
         LIMIT $1`,
        [limite]
    );
    return rows;
}

module.exports = {
    registrarConsulta, listarConsultas,
    buscarCliente, registrarCliente, autorizar, buscarCodigo, gastarCodigo, emitirTokens, renovar,
    verificarAcesso, revogarPorToken, listarConexoes, revogarConexao, hash,
};
