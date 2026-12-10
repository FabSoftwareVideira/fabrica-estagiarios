// Contas administradas pelo setor de estágios: criar, editar, ativar e excluir.
const { pool } = require('../../config/database');

// conta: 'aluno' | 'interno' (professor/servidor, com papéis) | 'supervisor' (externo).
// Quem cadastra é o setor de estágios (ou o administrador): a conta já nasce liberada.
// aprovado: false cria o supervisor externo pendente (precisa da aprovação do setor).
async function criarContaAdministrada({ nome, email, conta, matricula, curso, empresa, funcao, papeis = {}, aprovado = true }) {
    const externo = conta === 'supervisor';
    const { rows } = await pool.query(
        `WITH novo_usuario AS (
            INSERT INTO usuarios (nome, email, tipo, nome_confirmado)
            VALUES ($1, $2, $3::varchar, true)
            RETURNING id
        ),
        novo_aluno AS (
            INSERT INTO alunos (usuario_id, matricula, curso)
            SELECT id, $4, $5 FROM novo_usuario WHERE $3::varchar = 'aluno'
            RETURNING usuario_id
        ),
        novo_professor AS (
            INSERT INTO professores
                (usuario_id, cargo, aprovado, empresa_externa, funcao_externa, receber_relatorio_semanal,
                 papel_servidor, papel_orientador, papel_supervisor)
            SELECT id, $6::varchar, $13::boolean, $8, $9, $7::boolean, $10::boolean, $11::boolean, $12::boolean
            FROM novo_usuario WHERE $3::varchar = 'professor'
            RETURNING usuario_id
        )
        SELECT id FROM novo_usuario`,
        [
            nome, email, conta === 'aluno' ? 'aluno' : 'professor', matricula || null, curso || null,
            externo ? 'supervisor' : (papeis.admin ? 'admin' : 'comum'), !externo,
            externo ? (empresa || null) : null, externo ? (funcao || null) : null,
            !externo && Boolean(papeis.servidor), externo || Boolean(papeis.orientador), externo || Boolean(papeis.supervisor),
            !externo || aprovado !== false,
        ]
    );
    return rows[0].id;
}

// Edição pela gestão: nome e e-mail de qualquer conta. Trocar o e-mail desfaz
// o vínculo com a conta Google antiga; a conta Google do novo e-mail é
// vinculada no próximo login.
async function atualizarDadosAdmin(id, nome, email) {
    await pool.query(
        `UPDATE usuarios
         SET nome = $2,
             google_id = CASE WHEN LOWER(email) = LOWER($3) THEN google_id ELSE NULL END,
             email = $3,
             nome_confirmado = true
         WHERE id = $1`,
        [id, nome, email]
    );
}

async function definirAtivo(id, ativo) {
    const { rowCount } = await pool.query(
        'UPDATE usuarios SET ativo = $2 WHERE id = $1',
        [id, ativo]
    );
    return rowCount > 0;
}

// Referências que não impedem a exclusão: só registram quem alterou uma configuração.
const TABELAS_SEM_VINCULO = ['configuracoes_emails'];

async function excluirSeSemVinculos(id) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const usuario = await client.query(
            'SELECT id FROM usuarios WHERE id = $1 FOR UPDATE',
            [id]
        );
        if (!usuario.rows.length) {
            await client.query('ROLLBACK');
            return { excluido: false, motivo: 'nao_encontrado' };
        }

        // estudante com estágio definido (aprovado, com orientador ou supervisor,
        // empresa, ou já encerrado) tem vínculo mesmo sem atividades registradas
        const { rows: estagio } = await client.query(`
            SELECT (status <> 'lista_espera' OR orientador_id IS NOT NULL OR supervisor_id IS NOT NULL
                    OR empresa IS NOT NULL OR encerrado_em IS NOT NULL) AS com_estagio
            FROM alunos WHERE usuario_id = $1 FOR UPDATE`, [id]);
        if (estagio[0]?.com_estagio) {
            await client.query('ROLLBACK');
            return { excluido: false, motivo: 'vinculado' };
        }
        const { rows: referencias } = await client.query(
            `SELECT filho_ns.nspname AS filho_schema, filho.relname AS filho_tabela,
                    filho_col.attname AS filho_coluna,
                    pai.relname AS pai_tabela, pai_col.attname AS pai_coluna
             FROM pg_constraint fk
             JOIN pg_class filho ON filho.oid = fk.conrelid
             JOIN pg_namespace filho_ns ON filho_ns.oid = filho.relnamespace
             JOIN pg_class pai ON pai.oid = fk.confrelid
             JOIN pg_namespace pai_ns ON pai_ns.oid = pai.relnamespace
             JOIN LATERAL unnest(fk.conkey) WITH ORDINALITY AS chaves_filho(attnum, ordem) ON true
             JOIN LATERAL unnest(fk.confkey) WITH ORDINALITY AS chaves_pai(attnum, ordem)
               ON chaves_pai.ordem = chaves_filho.ordem
             JOIN pg_attribute filho_col ON filho_col.attrelid = filho.oid AND filho_col.attnum = chaves_filho.attnum
             JOIN pg_attribute pai_col ON pai_col.attrelid = pai.oid AND pai_col.attnum = chaves_pai.attnum
             WHERE fk.contype = 'f'
               AND filho_ns.nspname = 'public' AND pai_ns.nspname = 'public'
               AND pai.relname IN ('usuarios', 'alunos')
               AND cardinality(fk.conkey) = 1 AND cardinality(fk.confkey) = 1`,
        );

        for (const referencia of referencias) {
            const perfilProprio = referencia.pai_tabela === 'usuarios'
                && ['alunos', 'professores'].includes(referencia.filho_tabela)
                && referencia.filho_coluna === 'usuario_id';
            if (perfilProprio) continue;
            // registros administrativos que não são vínculo de estágio (ficam sem autor)
            if (TABELAS_SEM_VINCULO.includes(referencia.filho_tabela)) continue;

            const relacao = referencia.pai_tabela === 'usuarios'
                ? `SELECT EXISTS (
                       SELECT 1 FROM "${referencia.filho_schema}"."${referencia.filho_tabela}" filho
                       WHERE filho."${referencia.filho_coluna}" = $1
                   ) AS existe`
                : `SELECT EXISTS (
                       SELECT 1
                       FROM "${referencia.filho_schema}"."${referencia.filho_tabela}" filho
                       JOIN public.alunos pai
                         ON pai."${referencia.pai_coluna}" = filho."${referencia.filho_coluna}"
                       WHERE pai.usuario_id = $1
                   ) AS existe`;
            const { rows } = await client.query(relacao, [id]);
            if (rows[0].existe) {
                await client.query('ROLLBACK');
                return { excluido: false, motivo: 'vinculado' };
            }
        }

        await client.query('DELETE FROM usuarios WHERE id = $1', [id]);
        await client.query('COMMIT');
        return { excluido: true };
    } catch (erro) {
        await client.query('ROLLBACK');
        throw erro;
    } finally {
        client.release();
    }
}

module.exports = {
    criarContaAdministrada, atualizarDadosAdmin, definirAtivo, excluirSeSemVinculos,
};
