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
        'SELECT id, nome, documento, ativo, numero_convenio FROM concedentes WHERE ativo OR id = $1 ORDER BY nome',
        [concedenteAtualId]
    );
    return rows;
}

async function buscar(id) {
    const { rows } = await pool.query('SELECT * FROM concedentes WHERE id = $1', [id]);
    return rows[0] || null;
}

async function buscarPorDocumento(documento) {
    const { rows } = await pool.query('SELECT * FROM concedentes WHERE documento = $1', [documento]);
    return rows[0] || null;
}

async function criar({ nome, documento, usuarioId, numeroConvenio = null }) {
    const { rows } = await pool.query(
        'INSERT INTO concedentes (nome, documento, criado_por, numero_convenio) VALUES ($1, $2, $3, $4) RETURNING *',
        [nome, documento, usuarioId, numeroConvenio]
    );
    return rows[0];
}

// O nome novo também passa para os estágios em andamento: é ele que sai nas fichas.
async function atualizar(id, { nome, documento, numeroConvenio }) {
    const { rows } = await pool.query(
        `UPDATE concedentes SET nome = $2, documento = $3,
             numero_convenio = CASE WHEN $5::boolean THEN $4 ELSE numero_convenio END, atualizado_em = NOW()
         WHERE id = $1 RETURNING *`,
        [id, nome, documento, numeroConvenio ?? null, numeroConvenio !== undefined]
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

// Para a importação: as já cadastradas, pelo documento.
async function mapaPorDocumento() {
    const { rows } = await pool.query('SELECT id, nome, documento FROM concedentes');
    return new Map(rows.map((c) => [c.documento, { id: c.id, nome: c.nome }]));
}

// Grava a importação numa transação só: tudo ou nada. Documento que outra pessoa
// cadastrou no meio do caminho é ignorado (não duplica).
async function importar({ novas = [], atualizar: renomear = [] }, usuarioId) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        let criadas = 0;
        for (const c of novas) {
            const { rows } = await client.query(
                `INSERT INTO concedentes (nome, documento, criado_por) VALUES ($1, $2, $3)
                 ON CONFLICT (documento) DO NOTHING RETURNING id`,
                [c.nome, c.digitos, usuarioId]
            );
            criadas += rows.length;
        }
        for (const c of renomear) {
            await client.query('UPDATE concedentes SET nome = $2, atualizado_em = NOW() WHERE id = $1', [c.id, c.nome]);
            // o nome novo também vale para os estágios em andamento, como na edição
            await client.query('UPDATE alunos SET empresa = $2 WHERE concedente_id = $1 AND encerrado_em IS NULL', [c.id, c.nome]);
        }
        await client.query('COMMIT');
        return { criadas, atualizadas: renomear.length };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

module.exports = { listar, listarParaSelecao, buscar, buscarPorDocumento, criar, atualizar, definirAtivo, mapaPorDocumento, importar };
