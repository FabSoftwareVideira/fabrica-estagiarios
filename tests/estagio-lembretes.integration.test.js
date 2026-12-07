// Lembretes de atividades e migrações que os sustentam.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { executar, montarEmail } = require('../src/scripts/enviarLembretesAtividades');
const { executarJob } = require('../src/scripts/lembretesAtividadesJob');
const { estagioStatus, etapaAtual } = require('../src/config/status');
const { prepararEstagio, db, consultar, emailTeste, banco, logger, raiz } = require('./helpers/estagio');

prepararEstagio();

test('migração de desligamentos preserva atividades anteriores e pode ser reaplicada', async () => {
    const legado = new PGlite();
    try {
        await legado.exec(`
            CREATE TABLE usuarios (id integer PRIMARY KEY);
            CREATE TABLE alunos (usuario_id integer PRIMARY KEY REFERENCES usuarios(id));
            CREATE TABLE atividades (id integer PRIMARY KEY, aluno_id integer NOT NULL REFERENCES alunos(usuario_id));
            INSERT INTO usuarios VALUES (1);
            INSERT INTO alunos VALUES (1);
            INSERT INTO atividades VALUES (1, 1);`);
        const migracao = fs.readFileSync(path.join(raiz, 'db/migrations/030_desligamentos.sql'), 'utf8');
        await legado.exec(migracao);
        await legado.exec(migracao);
        const reversao = fs.readFileSync(path.join(raiz, 'db/migrations/031_reversao_desligamento.sql'), 'utf8');
        await legado.exec(reversao);
        await legado.exec(reversao);
        const { rows } = await legado.query(`SELECT a.versao_estagio, t.desligamento_id, t.contabilizar
            FROM alunos a JOIN atividades t ON t.aluno_id = a.usuario_id`);
        assert.deepEqual(rows, [{ versao_estagio: 0, desligamento_id: null, contabilizar: true }]);
    } finally {
        await legado.close();
    }
});
test('status arquivado prevalece sobre o status operacional sem alterar a etapa do estágio', () => {
    const aluno = { status: 'em_andamento', arquivado: true, encerrado_em: null };
    assert.deepEqual(estagioStatus(aluno), {
        chave: 'arquivado',
        label: 'Arquivado',
        classe: 'status-archived',
    });
    assert.equal(etapaAtual(aluno), 1);
});

test('lembretes: mais de 5 dias, apenas ativos, um e-mail individual e intervalo de 7 dias', async () => {
    await db.exec(`UPDATE alunos SET relatorio_atualizado_em = NOW() - INTERVAL '5 days' WHERE usuario_id = 2;
        UPDATE alunos SET relatorio_atualizado_em = NOW() - INTERVAL '4 days' WHERE usuario_id = 3;
        UPDATE alunos SET arquivado = true WHERE usuario_id = 4;
        UPDATE alunos SET encerrado_em = NOW() WHERE usuario_id = 5;
        UPDATE alunos SET status = 'concluido' WHERE usuario_id = 6;
        UPDATE alunos SET status = 'lista_espera' WHERE usuario_id = 7;
        UPDATE alunos SET relatorio_atualizado_em = NOW() WHERE usuario_id >= 8;`);
    const enviadas = [];
    assert.deepEqual(await executar(emailTeste(enviadas)), { enviados: 1, falhas: 0 });
    assert.equal(enviadas[0].to.address, 'aluno1@example.test');
    assert.equal(enviadas[0].bcc, undefined);
    assert.match(enviadas[0].text, /Empresa Exemplo/);
    assert.match(enviadas[0].text, /\/aluno\/nova-atividade/);
    assert.equal((await executar(emailTeste(enviadas))).enviados, 0);
    await db.exec(`UPDATE lembretes_atividades SET proximo_envio_em = NOW() WHERE aluno_id = 1`);
    assert.equal((await executar(emailTeste(enviadas))).enviados, 1);
});
test('registros retroativos e edições reiniciam o prazo; validação do supervisor não reinicia', async () => {
    await db.exec(`INSERT INTO atividades (aluno_id,data,horas,descricao) VALUES (1,'2025-01-01',2,'Registro retroativo');`);
    const atual = await consultar('SELECT relatorio_atualizado_em = NOW() AS recente FROM alunos WHERE usuario_id=1');
    assert.equal(atual.rows[0].recente, true);
    await db.exec(`UPDATE alunos SET relatorio_atualizado_em = NOW() - INTERVAL '6 days' WHERE usuario_id=1;
        UPDATE atividades SET status_validacao='validada', avaliado_em=NOW() WHERE aluno_id=1;`);
    assert.equal((await consultar('SELECT relatorio_atualizado_em < NOW() - INTERVAL \'5 days\' AS antigo FROM alunos WHERE usuario_id=1')).rows[0].antigo, true);
    await db.exec(`UPDATE atividades SET descricao='Descrição corrigida' WHERE aluno_id=1;`);
    assert.equal((await consultar('SELECT relatorio_atualizado_em = NOW() AS recente FROM alunos WHERE usuario_id=1')).rows[0].recente, true);
    await db.exec(`UPDATE alunos SET status='lista_espera' WHERE usuario_id=2; UPDATE alunos SET status='em_andamento' WHERE usuario_id=2;`);
    assert.equal((await consultar('SELECT relatorio_atualizado_em = NOW() AS recente FROM alunos WHERE usuario_id=2')).rows[0].recente, true);
});

test('lembretes: simulação conta apenas contas ativas com preferência ligada sem reservar envios', async () => {
    await db.exec(`UPDATE usuarios SET ativo=false WHERE id=1;
        UPDATE usuarios SET receber_lembretes_atividades=false WHERE id=2;`);
    const enviadas = [];
    const config = emailTeste(enviadas);
    config.configurarEmail = () => { throw new Error('Simulação não deve acessar SMTP'); };
    assert.deepEqual(await executarJob({ ...config, modo: 'simular' }), { modo: 'simular', elegiveis: 8 });
    assert.equal((await consultar('SELECT COUNT(*)::int AS total FROM lembretes_atividades')).rows[0].total, 0);
    assert.deepEqual(await executar(emailTeste(enviadas)), { enviados: 8, falhas: 0 });
    assert.ok(enviadas.every((m) => !['aluno1@example.test', 'aluno2@example.test'].includes(m.to.address)));
});

test('lembretes: diagnóstico autentica SMTP sem enviar nem consumir o intervalo', async () => {
    let verificacoes = 0, fechou = false;
    const resultado = await executarJob({ banco, logger, configurarEmail: () => ({ transporte: {
        async verify() { verificacoes++; },
        async sendMail() { assert.fail('Diagnóstico não pode enviar mensagens'); },
        close() { fechou = true; },
    } }) });
    assert.deepEqual(resultado, { modo: 'diagnostico', elegiveis: 10, smtp: true });
    assert.equal(verificacoes, 1); assert.equal(fechou, true);
    assert.equal((await consultar('SELECT COUNT(*)::int AS total FROM lembretes_atividades')).rows[0].total, 0);
});

test('lembretes: banco antigo ou trigger desativado bloqueia execução antes do SMTP', async () => {
    const config = { banco, logger, modo: 'enviar', configurarEmail: () => { assert.fail('SMTP não deve ser iniciado'); } };
    await db.exec('ALTER TABLE atividades DISABLE TRIGGER atividades_atualizam_relatorio');
    await assert.rejects(executarJob(config), /Banco não preparado.*trigger atividades_atualizam_relatorio/);
    await db.exec('ALTER TABLE atividades ENABLE TRIGGER atividades_atualizam_relatorio');
    await db.exec('ALTER TABLE usuarios DROP COLUMN receber_lembretes_atividades');
    await assert.rejects(executarJob(config), /usuarios.receber_lembretes_atividades.*runMigrations/);
});

test('lembretes: falha no diagnóstico libera SMTP sem registrar lembrete', async () => {
    let fechou = false;
    await assert.rejects(executarJob({ banco, logger, configurarEmail: () => ({ transporte: {
        async verify() { throw new Error('Autenticação SMTP recusada'); }, close() { fechou = true; },
    } }) }), /Autenticação SMTP recusada/);
    assert.equal(fechou, true);
    assert.equal((await consultar('SELECT COUNT(*)::int AS total FROM lembretes_atividades')).rows[0].total, 0);
});
test('falha SMTP não impede os demais envios nem causa tentativas a cada execução', async () => {
    const enviadas = [];
    const config = emailTeste(enviadas, async (msg) => {
        if (msg.to.address === 'aluno1@example.test') throw new Error('SMTP indisponível');
        enviadas.push(msg); return {};
    });
    assert.deepEqual(await executar(config), { enviados: 9, falhas: 1 });
    assert.equal((await consultar('SELECT enviado_em FROM lembretes_atividades WHERE aluno_id=1')).rows[0].enviado_em, null);
    assert.deepEqual(await executar(config), { enviados: 0, falhas: 0 });
});
test('outra execução com lock ativo não consulta nem envia destinatários', async () => {
    let consultas = 0, liberado = false;
    const r = await executar({ banco: { connect: async () => ({ query: async () => { consultas++; return { rows: [{ adquirido: false }] }; }, release() { liberado = true; } }) } });
    assert.equal(r.motivo, 'em_execucao'); assert.equal(consultas, 1); assert.equal(liberado, true);
});
test('reserva evita duplicação quando o banco falha depois da aceitação SMTP', async () => {
    await db.exec('UPDATE alunos SET arquivado=true WHERE usuario_id <> 1');
    const enviadas = [];
    const config = emailTeste(enviadas);
    config.banco = { connect: async () => ({ release() {}, query(sql, params) {
        if (sql.startsWith('UPDATE lembretes_atividades SET enviado_em')) throw new Error('Conexão interrompida');
        return consultar(sql, params);
    } }) };
    await assert.rejects(executar(config), /Conexão interrompida/);
    assert.equal(enviadas.length, 1);
    assert.equal((await executar(emailTeste(enviadas))).enviados, 0);
    assert.equal(enviadas.length, 1);
});
test('migração recupera o último registro legado sem reiniciar o prazo na reexecução', async () => {
    await db.exec(`DROP TRIGGER atividades_atualizam_relatorio ON atividades;
        DROP TRIGGER alunos_iniciam_prazo_relatorio ON alunos;
        ALTER TABLE alunos DROP COLUMN relatorio_atualizado_em;
        UPDATE alunos SET criado_em = NOW() - INTERVAL '10 days';
        INSERT INTO atividades (aluno_id,data,horas,descricao,criado_em)
        VALUES (1,'2025-01-01',2,'Registro legado',NOW() - INTERVAL '2 days');`);
    const sql = fs.readFileSync(path.join(raiz, 'db/migrations/016_lembretes_atividades.sql'), 'utf8');
    await db.exec(sql);
    const antes = await consultar('SELECT usuario_id, relatorio_atualizado_em FROM alunos ORDER BY usuario_id');
    await db.exec(sql);
    assert.deepEqual((await consultar('SELECT usuario_id, relatorio_atualizado_em FROM alunos ORDER BY usuario_id')).rows, antes.rows);
    assert.equal((await consultar(`SELECT relatorio_atualizado_em = NOW() - INTERVAL '2 days' AS correto FROM alunos WHERE usuario_id=1`)).rows[0].correto, true);
    assert.equal((await consultar(`SELECT relatorio_atualizado_em = NOW() - INTERVAL '10 days' AS correto FROM alunos WHERE usuario_id=2`)).rows[0].correto, true);
});
test('HTML do lembrete escapa dados do estudante', () => {
    const { html } = montarEmail({ nome: '<script>alert(1)</script>', empresa: 'A & B', carga_horaria: 60 }, 'https://example.test');
    assert.doesNotMatch(html, /<script>/); assert.match(html, /A &amp; B/);
});
