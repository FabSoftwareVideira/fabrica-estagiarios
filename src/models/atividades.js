const { pool } = require('../config/database');
const { escalaDoAluno, turnosNaData, cabeNoTurno, minutosHorario, minutosPlanejados } = require('../public/js/escala-atividade');

async function motivoBloqueio(aluno, data, inicio, fim, ignorarAtividadeId = null, banco = pool) {
    const turnos = turnosNaData(escalaDoAluno(aluno), data);
    if (!turnos.length) return 'dia_fora_escala';
    const duracao = minutosHorario(fim) - minutosHorario(inicio);
    if (!Number.isFinite(duracao) || !cabeNoTurno(turnos, inicio, fim)) return 'horario_fora_escala';

    const { rows: [ocupacao] } = await banco.query(
        `SELECT COALESCE(SUM(COALESCE(EXTRACT(EPOCH FROM (hora_fim - hora_inicio)) / 60, horas * 60)), 0) AS minutos,
                COALESCE(BOOL_OR(hora_inicio < $4::time AND hora_fim > $5::time), false) AS sobreposta
         FROM atividades
         WHERE aluno_id = $1 AND data = $2 AND desligamento_id IS NULL AND ($3::integer IS NULL OR id <> $3)`,
        [aluno.usuario_id, data, ignorarAtividadeId, fim, inicio]
    );
    if (ocupacao.sobreposta) return 'sobreposicao';
    if (Number(ocupacao.minutos) + duracao > Math.min(360, minutosPlanejados(turnos))) return 'limite_diario';
    return null;
}

async function listarPorAluno(alunoId) {
    const { rows } = await pool.query(
        `SELECT * FROM atividades WHERE aluno_id = $1 AND desligamento_id IS NULL ORDER BY data DESC, id DESC`,
        [alunoId]
    );
    return rows;
}

async function buscarPorIdDoAluno(atividadeId, alunoId) {
    const { rows } = await pool.query(
        'SELECT * FROM atividades WHERE id = $1 AND aluno_id = $2 AND desligamento_id IS NULL',
        [atividadeId, alunoId]
    );
    return rows[0] || null;
}

async function ultimaPorAluno(alunoId) {
    const { rows } = await pool.query(
        `SELECT * FROM atividades WHERE aluno_id = $1 AND desligamento_id IS NULL ORDER BY data DESC, id DESC LIMIT 1`,
        [alunoId]
    );
    return rows[0] || null;
}

// conexaoMcp: id da conexão do assistente de IA que registrou (origem 'assistente')
async function criar({ data, ...atividade }) {
    const { atividades } = await criarEmLote({ ...atividade, datas: [data] });
    return atividades[0] || null;
}

async function criarEmLote({ alunoId, datas, horaInicio, horaFim, horas, descricao, empresaAtual, supervisorAtual, versaoAtual, conexaoMcp = null }) {
    const dias = [...new Set(datas)];
    if (!dias.length) return { atividades: [] };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: alunos } = await client.query(
            'SELECT * FROM alunos WHERE usuario_id = $1 FOR UPDATE', [alunoId]);
        const aluno = alunos[0];
        if (!aluno || aluno.status !== 'em_andamento' || aluno.arquivado || aluno.encerrado_em
            || (empresaAtual !== undefined && aluno.empresa !== empresaAtual)
            || (supervisorAtual !== undefined && aluno.supervisor_id !== supervisorAtual)
            || (versaoAtual !== undefined && aluno.versao_estagio !== versaoAtual)) {
            await client.query('ROLLBACK');
            return { atividades: [] };
        }
        for (const data of dias) {
            const motivo = await motivoBloqueio(aluno, data, horaInicio, horaFim, null, client);
            if (motivo) {
                await client.query('ROLLBACK');
                return { atividades: [], motivo, data };
            }
        }
        const { rows } = await client.query(
            `INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, origem, mcp_conexao_id)
             SELECT $1, dia, $3, $4, $5, $6, $7, $8 FROM unnest($2::date[]) AS datas(dia) RETURNING *`,
            [alunoId, dias, horaInicio, horaFim, horas, descricao, conexaoMcp ? 'assistente' : 'sistema', conexaoMcp]);
        await client.query('COMMIT');
        return { atividades: rows };
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

// total de horas já registradas pelo aluno em um mesmo dia
async function somarHorasDoDia(alunoId, data, ignorarAtividadeId = null) {
    const { rows } = await pool.query(
        `SELECT COALESCE(SUM(horas), 0) AS total
         FROM atividades
         WHERE aluno_id = $1 AND data = $2 AND ($3::integer IS NULL OR id <> $3)`,
        [alunoId, data, ignorarAtividadeId]
    );
    return Number(rows[0].total);
}

async function atualizar({ atividadeId, alunoId, data, horaInicio, horaFim, horas, descricao, versaoAtual }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: alunos } = await client.query(
            'SELECT * FROM alunos WHERE usuario_id = $1 FOR UPDATE',
            [alunoId]
        );
        if (!alunos.length || alunos[0].status !== 'em_andamento'
            || alunos[0].arquivado || alunos[0].encerrado_em
            || (versaoAtual !== undefined && alunos[0].versao_estagio !== versaoAtual)) {
            await client.query('ROLLBACK');
            return { atividade: null, motivo: 'estagio_bloqueado' };
        }

        const { rows: atividades } = await client.query(
            `SELECT id FROM atividades WHERE id = $1 AND aluno_id = $2 AND desligamento_id IS NULL FOR UPDATE`,
            [atividadeId, alunoId]
        );
        if (!atividades.length) {
            await client.query('ROLLBACK');
            return { atividade: null, motivo: 'nao_encontrada' };
        }

        const motivo = await motivoBloqueio(alunos[0], data, horaInicio, horaFim, atividadeId, client);
        if (motivo) {
            await client.query('ROLLBACK');
            return { atividade: null, motivo };
        }
        const { rows } = await client.query(
            `UPDATE atividades
             SET data = $3, hora_inicio = $4, hora_fim = $5, horas = $6, descricao = $7,
                 status_validacao = 'pendente', avaliado_por = NULL, avaliado_em = NULL,
                 -- editada pela tela: o texto passa a ser do estudante
                 origem = 'sistema', mcp_conexao_id = NULL
             WHERE id = $1 AND aluno_id = $2
             RETURNING *`,
            [atividadeId, alunoId, data, horaInicio, horaFim, horas, descricao]
        );
        await client.query('COMMIT');
        return { atividade: rows[0], motivo: null };
    } catch (erro) {
        await client.query('ROLLBACK');
        throw erro;
    } finally {
        client.release();
    }
}

async function excluir({ atividadeId, alunoId, versaoAtual }) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: alunos } = await client.query(
            'SELECT status, arquivado, encerrado_em, versao_estagio FROM alunos WHERE usuario_id = $1 FOR UPDATE',
            [alunoId]
        );
        if (!alunos.length || alunos[0].status !== 'em_andamento'
            || alunos[0].arquivado || alunos[0].encerrado_em
            || (versaoAtual !== undefined && alunos[0].versao_estagio !== versaoAtual)) {
            await client.query('ROLLBACK');
            return { atividade: null, motivo: 'estagio_bloqueado' };
        }

        const { rows: atividades } = await client.query(
            'DELETE FROM atividades WHERE id = $1 AND aluno_id = $2 AND desligamento_id IS NULL RETURNING *',
            [atividadeId, alunoId]
        );
        if (!atividades.length) {
            await client.query('ROLLBACK');
            return { atividade: null, motivo: 'nao_encontrada' };
        }

        await client.query(
            `UPDATE alunos a
             SET status = CASE
                     WHEN a.status = 'lista_espera' THEN a.status
                     WHEN COALESCE((
                         SELECT SUM(horas) FROM atividades
                         WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar
                     ), 0) >= a.carga_horaria THEN 'concluido'
                     ELSE 'em_andamento'
                 END
             WHERE a.usuario_id = $1`,
            [alunoId]
        );
        await client.query('COMMIT');
        return { atividade: atividades[0], motivo: null };
    } catch (erro) {
        await client.query('ROLLBACK');
        throw erro;
    } finally {
        client.release();
    }
}

// valida/desvalida uma atividade e recalcula o status do aluno na mesma
// transação: se as horas validadas atingirem a carga horária, conclui o estágio;
// se a validação for removida e as horas caírem, volta para "em_andamento".
async function definirValidacao({ atividadeId, alunoId, status, validadorId }) {
    const statusValidos = ['pendente', 'validada', 'invalidada'];
    if (!statusValidos.includes(status)) {
        throw new Error('Status de validação inválido.');
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const { rows: bloqueio } = await client.query(
            'SELECT * FROM alunos WHERE usuario_id = $1 FOR UPDATE', [alunoId]);
        if (!bloqueio.length || Number(bloqueio[0].supervisor_id) !== Number(validadorId)
            || bloqueio[0].status === 'lista_espera' || bloqueio[0].arquivado || bloqueio[0].encerrado_em) {
            await client.query('ROLLBACK');
            return null;
        }
        // Com a FAC registrada, a avaliação do supervisor já considerou essas horas:
        // uma atividade validada não volta a ser invalidada (nem pendente).
        if (status !== 'validada') {
            const { rows: travada } = await client.query(
                `SELECT 1 FROM atividades t JOIN facs f ON f.aluno_id = t.aluno_id
                 WHERE t.id = $1 AND t.aluno_id = $2 AND t.status_validacao = 'validada'`, [atividadeId, alunoId]);
            if (travada.length) {
                await client.query('ROLLBACK');
                return { bloqueadoPelaFac: true };
            }
        }
        const { rows: atividades } = await client.query(
            `UPDATE atividades
             SET status_validacao = $3::varchar,
                 avaliado_por = CASE WHEN $3::varchar = 'pendente' THEN NULL ELSE $4::integer END,
                 avaliado_em = CASE WHEN $3::varchar = 'pendente' THEN NULL ELSE NOW() END
             WHERE id = $1 AND aluno_id = $2 AND desligamento_id IS NULL
             RETURNING *`,
            [atividadeId, alunoId, status, validadorId]
        );

        if (atividades.length === 0) {
            await client.query('ROLLBACK');
            return null;
        }

        const { rows: alunos } = await client.query(
            `UPDATE alunos a
             SET status = CASE
                     WHEN a.status = 'lista_espera' THEN a.status
                     WHEN COALESCE((
                         SELECT SUM(horas) FROM atividades
                         WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar
                     ), 0) >= a.carga_horaria THEN 'concluido'
                     ELSE 'em_andamento'
                 END
             WHERE a.usuario_id = $1
             RETURNING a.status`,
            [alunoId]
        );

        await client.query('COMMIT');

        return {
            atividade: atividades[0],
            status: alunos[0] ? alunos[0].status : null,
        };
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

module.exports = {
    listarPorAluno,
    buscarPorIdDoAluno,
    ultimaPorAluno,
    criar,
    criarEmLote,
    atualizar,
    excluir,
    definirValidacao,
    somarHorasDoDia,
    motivoBloqueio,
};
