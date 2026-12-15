// Listas de contas: gestão de usuários e escolha de orientador e supervisor.
const { pool } = require('../../config/database');

async function listarTodos({
    busca = '',
    tipo = '',
    situacao = '',
    ordenarPor = 'nome',
    direcao = 'asc',
    limite = 10,
    offset = 0,
} = {}) {
    const valores = [];
    const condicoes = [];
    const termo = String(busca || '').trim();
    if (termo) {
        valores.push(`%${termo}%`);
        condicoes.push(`(u.nome ILIKE $${valores.length} OR u.email ILIKE $${valores.length})`);
    }
    if (tipo === 'aluno') condicoes.push("u.tipo = 'aluno'");
    if (tipo === 'professor') condicoes.push("u.tipo = 'professor' AND COALESCE(p.cargo, 'comum') <> 'supervisor'");
    if (tipo === 'servidor') condicoes.push("u.tipo = 'professor' AND p.cargo <> 'supervisor' AND p.papel_servidor");
    if (tipo === 'supervisor') condicoes.push("u.tipo = 'professor' AND p.cargo = 'supervisor'");
    if (situacao === 'ativo') condicoes.push('u.ativo = true');
    if (situacao === 'desativado') condicoes.push('u.ativo = false');
    if (situacao === 'pendente') condicoes.push("u.tipo = 'professor' AND p.cargo = 'supervisor' AND p.aprovado = false");
    if (situacao === 'aprovado') condicoes.push("u.tipo = 'professor' AND p.cargo = 'supervisor' AND p.aprovado = true");
    const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const orderBy = {
        nome: 'u.nome',
        email: 'u.email',
        tipo: "CASE WHEN u.tipo = 'aluno' THEN 'Estudante' WHEN p.cargo = 'supervisor' THEN 'Supervisor externo' WHEN p.papel_servidor AND NOT p.papel_orientador THEN 'Servidor' ELSE 'Professor' END",
        criado_em: 'u.criado_em',
        situacao: `CASE WHEN u.ativo = false THEN 2 WHEN p.cargo = 'supervisor' AND p.aprovado = false THEN 1 ELSE 0 END`,
    }[ordenarPor] || 'u.nome';
    const orderDirection = direcao === 'desc' ? 'DESC' : 'ASC';

    const { rows: totais } = await pool.query(
        `SELECT COUNT(*)::int AS total
         FROM usuarios u
         LEFT JOIN professores p ON p.usuario_id = u.id
         LEFT JOIN alunos a ON a.usuario_id = u.id
         ${where}`,
        valores
    );
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, u.tipo, u.ativo, u.criado_em,
                p.cargo, p.aprovado AS supervisor_aprovado,
                p.papel_servidor, p.papel_orientador, p.papel_supervisor,
                p.empresa_externa, p.funcao_externa,
                a.matricula, a.status AS status_estagio
         FROM usuarios u
         LEFT JOIN professores p ON p.usuario_id = u.id
         LEFT JOIN alunos a ON a.usuario_id = u.id
         ${where}
         ORDER BY ${orderBy} ${orderDirection} NULLS LAST, u.id ASC
         LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
        [...valores, limite, offset]
    );
    return { usuarios: rows, total: totais[0].total };
}

async function listarSupervisoresPendentes(busca = '') {
    const valores = [];
    let where = "p.cargo = 'supervisor' AND p.aprovado = false";
    const termo = String(busca || '').trim();
    if (termo) {
        valores.push(`%${termo}%`);
        where += ` AND (u.nome ILIKE $1 OR u.email ILIKE $1 OR p.empresa_externa ILIKE $1)`;
    }
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, u.ativo, p.empresa_externa, p.funcao_externa
         FROM professores p
         JOIN usuarios u ON u.id = p.usuario_id
         WHERE ${where}
         ORDER BY u.criado_em, u.nome`,
        valores
    );
    return rows;
}

async function contarSupervisoresPendentes() {
    const { rows } = await pool.query(
        "SELECT COUNT(*)::int AS total FROM professores WHERE cargo = 'supervisor' AND aprovado = false"
    );
    return rows[0].total;
}

async function listarProfessores() {
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, p.cpf FROM usuarios u
         JOIN professores p ON p.usuario_id = u.id
         WHERE u.tipo = 'professor' AND u.ativo = true
           AND p.cargo <> 'supervisor' AND p.papel_orientador AND p.aprovado = true
         ORDER BY u.nome`
    );
    return rows;
}

// Pessoas internas com o papel de supervisor (o supervisor externo vem de listarSupervisores).
async function listarSupervisoresInternos() {
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, p.cpf,
                ARRAY(
                    SELECT p.empresa_externa WHERE NULLIF(TRIM(p.empresa_externa), '') IS NOT NULL
                    UNION
                    SELECT COALESCE(c.nome, a.empresa) FROM alunos a
                    LEFT JOIN concedentes c ON c.id = a.concedente_id
                    WHERE a.supervisor_id = u.id AND NOT a.arquivado AND a.encerrado_em IS NULL
                      AND COALESCE(c.nome, a.empresa) IS NOT NULL
                ) AS empresas
         FROM usuarios u
         JOIN professores p ON p.usuario_id = u.id
         WHERE u.tipo = 'professor' AND u.ativo = true
           AND p.cargo <> 'supervisor' AND p.papel_supervisor AND p.aprovado = true
         ORDER BY u.nome`
    );
    return rows;
}

async function listarSupervisores() {
    const { rows } = await pool.query(
        `SELECT u.id, u.nome, u.email, p.cpf,
                ARRAY(
                    SELECT p.empresa_externa WHERE NULLIF(TRIM(p.empresa_externa), '') IS NOT NULL
                    UNION
                    SELECT COALESCE(c.nome, a.empresa) FROM alunos a
                    LEFT JOIN concedentes c ON c.id = a.concedente_id
                    WHERE a.supervisor_id = u.id AND NOT a.arquivado AND a.encerrado_em IS NULL
                      AND COALESCE(c.nome, a.empresa) IS NOT NULL
                ) AS empresas
         FROM usuarios u
         JOIN professores p ON p.usuario_id = u.id
         WHERE u.tipo = 'professor' AND u.ativo = true
           AND p.cargo = 'supervisor' AND p.aprovado = true
         ORDER BY u.nome`
    );
    return rows;
}

module.exports = {
    listarTodos, listarSupervisoresPendentes, contarSupervisoresPendentes, listarProfessores, listarSupervisoresInternos, listarSupervisores,
};
