// Proteções contra uso indevido das rotas: e-mail do administrador principal,
// CPF dos supervisores, rascunho do estudante, sessões depois de uma restauração,
// tamanho do corpo e resposta a requisições malformadas.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarAmbiente, PESSOAS, CURSO } = require('./helpers/ambiente');
const { ADMIN_PRINCIPAL_EMAIL } = require('../src/config/constants');
const { tratarErro } = require('../src/middleware/seguranca');
const backups = require('../src/services/backups');

let amb;
const { admin, servidora, orientadora, supervisor, outroProfessor, ana, carla } = PESSOAS;
const CPF = '52998224725';

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const comEmailPrincipal = () => amb.sql('SELECT id FROM usuarios WHERE LOWER(email) = LOWER($1)', [ADMIN_PRINCIPAL_EMAIL]);
const cargoDe = async (id) => (await amb.sql('SELECT cargo FROM professores WHERE usuario_id = $1', [id]))[0].cargo;

test('só um administrador coloca o e-mail do administrador principal numa conta', async () => {
    const tentativas = [
        ['/professor/usuarios', { tipo: 'interno', nome: 'Falso Admin', email: ADMIN_PRINCIPAL_EMAIL, papeis: 'servidor' }],
        [`/professor/usuarios/${outroProfessor}`, { nome: 'Otto', email: ADMIN_PRINCIPAL_EMAIL.toUpperCase(), papeis: 'orientador' }],
        [`/professor/aluno/${ana}/dados`, { nome: 'Ana', email: ADMIN_PRINCIPAL_EMAIL, matricula: '2024001', curso: CURSO }],
    ];
    for (const [rota, corpo] of tentativas) {
        await amb.pedir(rota, { como: servidora, corpo });
        assert.match(amb.flash(servidora).message, /reservado ao administrador principal/, rota);
        assert.deepEqual(await comEmailPrincipal(), [], rota);
    }
    const inclusao = await amb.pedir('/professor/estagios', { como: servidora, corpo: { modo: 'novo', nome: 'Novo', email: ADMIN_PRINCIPAL_EMAIL } });
    assert.equal(inclusao.status, 422);
    assert.match(await inclusao.text(), /reservado ao administrador principal/);

    await amb.pedir(`/professor/usuarios/${outroProfessor}`, { como: admin, corpo: { nome: 'Otto', email: ADMIN_PRINCIPAL_EMAIL, papeis: 'orientador' } });
    assert.deepEqual(await comEmailPrincipal(), [{ id: outroProfessor }]);
});

test('servidor não transforma em administrador uma conta comum que tenha o e-mail principal', async () => {
    await amb.sql('UPDATE usuarios SET email = $1 WHERE id = $2', [ADMIN_PRINCIPAL_EMAIL, outroProfessor]);
    await amb.pedir(`/professor/usuarios/${outroProfessor}/papeis`, { como: servidora, corpo: { papeis: 'orientador' } });
    assert.equal(await cargoDe(outroProfessor), 'comum');
    await amb.pedir(`/professor/usuarios/${outroProfessor}`, { como: servidora, corpo: { nome: 'Otto', email: ADMIN_PRINCIPAL_EMAIL, papeis: 'orientador' } });
    assert.equal(await cargoDe(outroProfessor), 'comum');
    // a mesma ação feita por um administrador devolve o papel ao principal
    await amb.pedir(`/professor/usuarios/${outroProfessor}/papeis`, { como: admin, corpo: { papeis: 'orientador' } });
    assert.equal(await cargoDe(outroProfessor), 'admin');
});

test('o CPF dos supervisores só aparece para o setor de estágios', async () => {
    await amb.sql('UPDATE professores SET cpf = $1 WHERE usuario_id = $2', [CPF, supervisor]);
    const doOrientador = await (await amb.pedir(`/professor/aluno/${ana}`, { como: orientadora })).text();
    assert.doesNotMatch(doOrientador, /529\.982\.247-25|52998224725/);
    assert.match(doOrientador, /data-cpf-cadastrado/);
    const doSetor = await (await amb.pedir(`/professor/aluno/${ana}`, { como: servidora })).text();
    assert.match(doSetor, /data-cpf="529\.982\.247-25"/);
});

test('o orientador completa o CPF que falta, mas não troca o cadastrado', async () => {
    const editar = (como, cpf) => amb.pedir(`/professor/aluno/${ana}`, { como, corpo: {
        versao_estagio: '0', orientador_id: String(orientadora), supervisor_id: String(supervisor), carga_horaria: '100', supervisor_cpf: cpf } });
    const gravado = async () => (await amb.sql('SELECT cpf FROM professores WHERE usuario_id = $1', [supervisor]))[0].cpf;
    const versao = async () => (await amb.sql('SELECT versao_estagio FROM alunos WHERE usuario_id = $1', [ana]))[0].versao_estagio;
    assert.equal(await versao(), 0);
    await editar(orientadora, '529.982.247-25');
    assert.equal(await gravado(), CPF);
    await editar(orientadora, '111.444.777-35');
    assert.equal(await gravado(), CPF);
    await editar(servidora, '111.444.777-35');
    assert.equal(await gravado(), '11144477735');
});

test('o rascunho que o estudante ainda não enviou não é lido, alterado nem excluído pelo setor', async () => {
    await amb.sql("INSERT INTO estagios_rascunhos (id, dados, criado_por, atualizado_por, aluno_id) VALUES (900, '{\"nome\":\"original\"}', $1, $1, $1)", [carla]);
    await amb.pedir('/professor/estagios/rascunho', { como: servidora, corpo: { rascunho_id: '900', nome: 'invadido' } });
    await amb.pedir('/professor/estagios/rascunhos/900/excluir', { como: servidora, corpo: {} });
    assert.equal(amb.flash(servidora).message, 'Rascunho não encontrado.');
    assert.equal((await amb.pedir('/professor/estagios/novo?rascunho=900', { como: servidora })).local, '/professor/estagios');
    assert.deepEqual(await amb.sql('SELECT dados FROM estagios_rascunhos WHERE id = 900'), [{ dados: { nome: 'original' } }]);
});

test('o CSV grande só é lido depois de conferido o acesso', async () => {
    const conteudo = 'x'.repeat(300 * 1024);
    // sem permissão, a resposta é a do guarda, qualquer que seja o tamanho
    const negado = await amb.pedir('/professor/concedentes/importar', { como: orientadora, corpo: { conteudo } });
    assert.equal(negado.local, '/professor/inicio');
    // o setor envia até 2 MB; as demais rotas mantêm o limite padrão
    assert.notEqual((await amb.pedir('/professor/concedentes/importar', { como: servidora, corpo: { conteudo } })).status, 500);
    assert.equal((await amb.pedir('/professor/concedentes/importar', { como: servidora, corpo: { conteudo: 'nome;documento\nAgro;11222333000181' } })).status, 200);
});

test('erros do cliente respondem 4xx; os do sistema respondem 500 sem detalhes', (t) => {
    const registro = t.mock.method(console, 'error', () => {});
    const tratar = (err) => {
        const r = { status(codigo) { r.codigo = codigo; return r; }, send(texto) { r.texto = texto; return r; } };
        tratarErro(err, {}, r, () => {});
        return r;
    };
    assert.equal(tratar({ status: 413 }).codigo, 413);
    assert.equal(tratar({ statusCode: 400 }).codigo, 400);
    assert.equal(registro.mock.callCount(), 0);
    const interno = tratar(new Error('senha do banco'));
    assert.equal(interno.codigo, 500);
    assert.doesNotMatch(interno.texto, /senha/);
    assert.equal(registro.mock.callCount(), 1);
    let repassado = false;
    tratarErro(new Error('x'), {}, { headersSent: true }, () => { repassado = true; });
    assert.equal(repassado, true);
});

test('restauração devolve só as sessões de quem é a mesma pessoa no banco restaurado', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backups-sessoes-'));
    process.env.BACKUP_DIR = dir;
    fs.writeFileSync(path.join(dir, 'estagiarios_diario_2026-11-10_030000.dump'), 'PGDMP');
    const sessao = (sid, user) => amb.sql('INSERT INTO "session" (sid, sess, expire) VALUES ($1, $2, NOW() + INTERVAL \'1 hour\')', [sid, JSON.stringify({ user })]);
    await amb.sql('CREATE TABLE IF NOT EXISTS "session" (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamp(6) NOT NULL)');
    await sessao('mesma', { id: admin, email: 'admin@ifc.edu.br' });
    await sessao('outra', { id: outroProfessor, email: 'outro@ifc.edu.br' });
    await sessao('anonima', undefined);
    backups.usarExecutor(async (programa, args) => {
        const arquivo = (args.find((a) => a.startsWith('--file=')) || '').slice(7);
        if (arquivo) fs.writeFileSync(arquivo, 'conteúdo');
        if (programa === 'psql') {
            // no banco restaurado, o id do outro professor é de outra conta, e há uma sessão antiga
            await amb.sql("UPDATE usuarios SET email = 'alguem@ifc.edu.br' WHERE id = $1", [outroProfessor]);
            await sessao('do-backup', { id: admin, email: 'admin@ifc.edu.br' });
        }
        return args[0] === '--list' ? '1; 1 1 TABLE public usuarios x\n2; 1 1 TABLE public alunos x\n' : '';
    });
    try {
        await backups.restaurar('estagiarios_diario_2026-11-10_030000.dump');
        assert.deepEqual((await amb.sql('SELECT sid FROM "session" ORDER BY sid')).map((s) => s.sid), ['anonima', 'mesma']);

        // quem restaurou também deixa de estar conectado se o id agora é de outra pessoa
        backups.usarExecutor(async (programa, args) => {
            const arquivo = (args.find((a) => a.startsWith('--file=')) || '').slice(7);
            if (arquivo) fs.writeFileSync(arquivo, 'conteúdo');
            if (programa === 'psql') {
                await amb.sql("UPDATE usuarios SET email = 'novo-dono@ifc.edu.br' WHERE id = $1", [admin]);
                await amb.sql('CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
                for (const nome of fs.readdirSync(path.join(__dirname, '../db/migrations')).filter((n) => n.endsWith('.sql'))) {
                    await amb.sql('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [nome]);
                }
            }
            return args[0] === '--list' ? '1; 1 1 TABLE public usuarios x\n2; 1 1 TABLE public alunos x\n' : '';
        });
        const r = await amb.pedir('/professor/administracao/backups/estagiarios_diario_2026-11-10_030000.dump/restaurar', { como: admin, corpo: { confirmacao: 'RESTAURAR' } });
        assert.equal(r.local, '/login');
    } finally {
        backups.usarExecutor(null);
        delete process.env.BACKUP_DIR;
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
