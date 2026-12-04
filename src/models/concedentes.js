// Empresas e pessoas concedentes, cadastradas previamente pelo setor de estágios.
const { pool } = require('../config/database');

async function listar({ busca = '', incluirInativas = true } = {}) {
    const termo = String(busca || '').trim();
    const digitos = termo.replace(/\D/g, '');
    const { rows } = await pool.query(
        `SELECT c.*,
                (SELECT COUNT(*) FROM alunos a
                  WHERE a.concedente_id = c.id AND NOT a.arquivado AND a.encerrado_em IS NULL)::int AS estagios_ativos
         FROM concedentes c
         WHERE ($1::boolean OR c.ativo)
           AND ($2 = '' OR c.nome ILIKE '%' || $2 || '%' OR ($3 <> '' AND c.documento LIKE '%' || $3 || '%'))
         ORDER BY c.ativo DESC, c.nome`,
        [incluirInativas, termo, digitos]
    );
    return rows;
}

// Opções do formulário do estágio: as ativas e, se houver, a que o estágio já usa.
async function listarParaSelecao(concedenteAtualId = null) {
    const { rows } = await pool.query(
        'SELECT id, nome, documento, ativo FROM concedentes WHERE ativo OR id = $1 ORDER BY nome',
        [concedenteAtualId]
    );
    return rows;
}

async function buscar(id) {
    const { rows } = await pool.query('SELECT * FROM concedentes WHERE id = $1', [id]);
    return rows[0] || null;
}

async function criar({ nome, documento, usuarioId }) {
    const { rows } = await pool.query(
        'INSERT INTO concedentes (nome, documento, criado_por) VALUES ($1, $2, $3) RETURNING *',
        [nome, documento, usuarioId]
    );
    return rows[0];
}

// O nome novo também passa para os estágios em andamento: é ele que sai nas fichas.
async function atualizar(id, { nome, documento }) {
    const { rows } = await pool.query(
        `UPDATE concedentes SET nome = $2, documento = $3, atualizado_em = NOW()
         WHERE id = $1 RETURNING *`,
        [id, nome, documento]
    );
    if (rows[0]) {
        await pool.query(
            'UPDATE alunos SET empresa = $2 WHERE concedente_id = $1 AND encerrado_em IS NULL',
            [id, nome]
        );
    }
    return rows[0] || null;
}

async function definirAtivo(id, ativo) {
    const { rowCount } = await pool.query(
        'UPDATE concedentes SET ativo = $2, atualizado_em = NOW() WHERE id = $1',
        [id, ativo]
    );
    return rowCount > 0;
}

module.exports = { listar, listarParaSelecao, buscar, criar, atualizar, definirAtivo };
