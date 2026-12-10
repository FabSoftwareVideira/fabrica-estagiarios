const { pool } = require('../config/database');

const DIAS_GUARDADAS = 90;

// Uma linha por pessoa ativa; se ela já tem o mesmo aviso sem ler, soma nele.
async function criar(tipo, alunoId, usuarioIds, detalhe = null) {
    await pool.query(`
        INSERT INTO notificacoes (usuario_id, aluno_id, tipo, detalhe)
        SELECT u.id, $2, $3, $4 FROM usuarios u WHERE u.id = ANY($1::int[]) AND u.ativo
        ON CONFLICT (usuario_id, aluno_id, tipo) WHERE lida_em IS NULL
        DO UPDATE SET quantidade = notificacoes.quantidade + 1, detalhe = EXCLUDED.detalhe, criada_em = NOW()`,
    [usuarioIds, alunoId, tipo, detalhe]);
    await pool.query(`DELETE FROM notificacoes WHERE criada_em < NOW() - INTERVAL '${DIAS_GUARDADAS} days'`);
}

async function existe(tipo, alunoId, detalhe) {
    const { rows } = await pool.query('SELECT 1 FROM notificacoes WHERE tipo = $1 AND aluno_id = $2 AND detalhe = $3 LIMIT 1', [tipo, alunoId, detalhe]);
    return rows.length > 0;
}

// A tarefa foi feita ou deixou de existir: some para quem ainda não tinha lido.
async function resolver(tipo, alunoId) {
    await pool.query('DELETE FROM notificacoes WHERE tipo = $1 AND aluno_id = $2 AND lida_em IS NULL', [tipo, alunoId]);
}

// Supervisor pendente aprovado: some o aviso de cada estágio que ele supervisiona.
async function resolverSupervisorPendente(supervisorId) {
    await pool.query(`DELETE FROM notificacoes WHERE tipo = 'supervisor_pendente' AND lida_em IS NULL
        AND aluno_id IN (SELECT usuario_id FROM alunos WHERE supervisor_id = $1)`, [supervisorId]);
}

// Consulta direta: models/facs depende do middleware de sessão, que usa este módulo.
async function temFac(alunoId) {
    const { rows } = await pool.query('SELECT 1 FROM facs WHERE aluno_id = $1', [alunoId]);
    return rows.length > 0;
}

// Setor de estágios; sem ninguém nesse papel, os administradores.
async function idsDoSetor() {
    const { rows } = await pool.query(`
        SELECT p.usuario_id, p.papel_servidor FROM professores p JOIN usuarios u ON u.id = p.usuario_id
        WHERE u.ativo AND p.cargo <> 'supervisor' AND (p.papel_servidor OR p.cargo = 'admin')`);
    const servidores = rows.filter((p) => p.papel_servidor);
    return (servidores.length ? servidores : rows).map((p) => p.usuario_id);
}

const SELECAO = `
    SELECT n.*, u.nome AS aluno_nome, a.supervisor_id,
           (SELECT r.id FROM estagios_rascunhos r WHERE r.aluno_id = n.aluno_id AND r.enviado_em IS NOT NULL) AS rascunho_id
    FROM notificacoes n
    JOIN usuarios u ON u.id = n.aluno_id
    JOIN alunos a ON a.usuario_id = n.aluno_id
    WHERE n.usuario_id = $1`;

async function listar(usuarioId, limite) {
    const { rows } = await pool.query(`${SELECAO} ORDER BY n.criada_em DESC, n.id DESC LIMIT $2`, [usuarioId, limite]);
    return rows;
}

async function contarNaoLidas(usuarioId) {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS total FROM notificacoes WHERE usuario_id = $1 AND lida_em IS NULL', [usuarioId]);
    return rows[0].total;
}

async function abrir(id, usuarioId) {
    const { rows } = await pool.query(`${SELECAO} AND n.id = $2`, [usuarioId, id]);
    if (rows[0]) await pool.query('UPDATE notificacoes SET lida_em = NOW() WHERE id = $1 AND lida_em IS NULL', [id]);
    return rows[0] || null;
}

async function marcarTodas(usuarioId) {
    await pool.query('UPDATE notificacoes SET lida_em = NOW() WHERE usuario_id = $1 AND lida_em IS NULL', [usuarioId]);
}

module.exports = { criar, existe, resolver, temFac, idsDoSetor, listar, contarNaoLidas, abrir, marcarTodas, DIAS_GUARDADAS, resolverSupervisorPendente };
