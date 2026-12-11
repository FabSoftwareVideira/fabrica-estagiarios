// Administração > Backups (só administrador): lista, gera, baixa, exclui e
// restaura. pg_dump, pg_restore e psql são simulados: o que importa aqui são as
// conferências, a ordem dos passos e o formato dos arquivos (o mesmo do container).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const backups = require('../src/services/backups');

let amb;
let dir;
let chamadas;
let indice;
const { admin, servidora, orientadora } = PESSOAS;
const INDICE_OK = '; Archive\n1; 2615 2200 TABLE public usuarios postgres\n2; 2615 2201 TABLE public alunos postgres\n';

function executorFalso(programa, args) {
    chamadas.push([programa, ...args]);
    const arquivo = (args.find((a) => a.startsWith('--file=')) || '').slice(7);
    if (programa === 'pg_dump') fs.writeFileSync(arquivo, 'PGDMP conteúdo do banco');
    if (programa === 'pg_restore' && args[0] === '--list') return Promise.resolve(indice);
    if (programa === 'pg_restore' && arquivo) fs.writeFileSync(arquivo, 'CREATE SCHEMA public;\nCREATE TABLE usuarios ();\n');
    return Promise.resolve('');
}

before(async () => {
    amb = await criarAmbiente();
    backups.usarExecutor(executorFalso);
});
beforeEach(async () => {
    await amb.semear();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backups-teste-'));
    process.env.BACKUP_DIR = dir;
    chamadas = [];
    indice = INDICE_OK;
});
after(async () => { backups.usarExecutor(null); delete process.env.BACKUP_DIR; await amb.fechar(); });

const pagina = async (como = admin) => (await amb.pedir('/professor/administracao/backups', { como })).text();
const arquivosDaPasta = () => fs.readdirSync(dir).sort();
const gravarBackup = (nome, conteudo = 'PGDMP antigo') => {
    fs.writeFileSync(path.join(dir, nome), conteudo);
    return nome;
};

test('só o administrador vê e usa os backups', async () => {
    for (const quem of [servidora, orientadora]) {
        assert.equal((await amb.pedir('/professor/administracao/backups', { como: quem })).local, '/professor/dashboard');
        await amb.pedir('/professor/administracao/backups', { como: quem, corpo: {} });
    }
    assert.deepEqual(arquivosDaPasta(), []);
    assert.match(await (await amb.pedir('/professor/administracao', { como: admin })).text(), /href="\/professor\/administracao\/backups" class="action-card"/);
    assert.doesNotMatch(await (await amb.pedir('/professor/administracao', { como: servidora })).text(), /administracao\/backups/);
});

test('lista os backups da pasta, do mais recente para o mais antigo, com a origem', async () => {
    gravarBackup('estagiarios_diario_2026-11-10_030000.dump');
    gravarBackup('estagiarios_manual_2026-11-20_101500.dump');
    gravarBackup('estagiarios-vps-antiga.dump');
    gravarBackup('nao-e-backup.txt');
    const html = await pagina();
    const posicao = (nome) => html.indexOf(nome);
    assert.ok(posicao('estagiarios_manual_2026-11-20_101500.dump') < posicao('estagiarios_diario_2026-11-10_030000.dump'));
    assert.match(html, /Automático \(diário\)/);
    assert.match(html, /Trazido de fora/);
    assert.doesNotMatch(html, /nao-e-backup/);
});

test('backup manual no mesmo formato do container: .dump conferido e .sha256 ao lado', async () => {
    const resposta = await amb.pedir('/professor/administracao/backups', { como: admin, corpo: {} });
    assert.equal(resposta.local, '/professor/administracao/backups');
    assert.match(amb.flash(admin).message, /Backup criado: estagiarios_manual_\d{4}-\d{2}-\d{2}_\d{6}\.dump/);
    const [dump, sha] = arquivosDaPasta();
    assert.match(dump, /^estagiarios_manual_.*\.dump$/);
    assert.equal(sha, `${dump}.sha256`);
    assert.match(fs.readFileSync(path.join(dir, sha), 'utf8'), new RegExp(`^[0-9a-f]{64}  ${dump}\\n$`));
    assert.deepEqual(chamadas.map((c) => c[0]), ['pg_dump', 'pg_restore']);
    assert.ok(chamadas[0].includes('--format=custom'));
});

test('falha no pg_dump não deixa arquivo pela metade', async () => {
    backups.usarExecutor(async (programa, args) => {
        if (programa === 'pg_dump') {
            fs.writeFileSync(args.find((a) => a.startsWith('--file=')).slice(7), 'pela metade');
            throw Object.assign(new Error('pg_dump falhou: sem conexão'), { codigo: 'falha_programa' });
        }
        return '';
    });
    try {
        await amb.pedir('/professor/administracao/backups', { como: admin, corpo: {} });
        assert.match(amb.flash(admin).message, /Não foi possível criar o backup: pg_dump falhou/);
        assert.deepEqual(arquivosDaPasta(), []);
    } finally {
        backups.usarExecutor(executorFalso);
    }
});

test('baixar e excluir; nomes fora da pasta são recusados', async () => {
    const nome = gravarBackup('estagiarios_manual_2026-11-20_101500.dump', 'PGDMP conteúdo');
    fs.writeFileSync(path.join(dir, `${nome}.sha256`), 'x');
    const download = await amb.pedir(`/professor/administracao/backups/${nome}`, { como: admin });
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment; filename="?estagiarios_manual_2026-11-20_101500\.dump"?$/);
    assert.equal(await download.text(), 'PGDMP conteúdo');
    for (const nomeRuim of ['..%2F..%2Fetc%2Fpasswd', '%2Fetc%2Fpasswd.dump', 'inexistente.dump']) {
        assert.equal((await amb.pedir(`/professor/administracao/backups/${nomeRuim}`, { como: admin })).status, 404, nomeRuim);
    }

    await amb.pedir(`/professor/administracao/backups/${nome}/excluir`, { como: admin, corpo: {} });
    assert.equal(amb.flash(admin).message, 'Backup excluído.');
    assert.deepEqual(arquivosDaPasta(), []);
});

test('restaurar exige digitar RESTAURAR', async () => {
    const nome = gravarBackup('estagiarios_manual_2026-11-20_101500.dump');
    await amb.pedir(`/professor/administracao/backups/${nome}/restaurar`, { como: admin, corpo: { confirmacao: 'sim' } });
    assert.match(amb.flash(admin).message, /digite RESTAURAR/);
    assert.deepEqual(chamadas, []);
});

test('restaurar recusa arquivo corrompido ou de outro sistema sem tocar no banco', async () => {
    const corrompido = gravarBackup('estagiarios_manual_2026-11-20_101500.dump');
    fs.writeFileSync(path.join(dir, `${corrompido}.sha256`), `${'0'.repeat(64)}  ${corrompido}\n`);
    await amb.pedir(`/professor/administracao/backups/${corrompido}/restaurar`, { como: admin, corpo: { confirmacao: 'RESTAURAR' } });
    assert.match(amb.flash(admin).message, /SHA-256 não confere/);

    const outro = gravarBackup('outro-sistema.dump');
    indice = '; Archive\n1; 2615 2200 TABLE public pedidos postgres\n';
    await amb.pedir(`/professor/administracao/backups/${outro}/restaurar`, { como: admin, corpo: { confirmacao: 'RESTAURAR' } });
    assert.match(amb.flash(admin).message, /não tem a tabela "usuarios"/);
    assert.ok(!chamadas.some((c) => c[0] === 'psql'));
    assert.ok(!arquivosDaPasta().some((n) => n.includes('antes-da-restauracao')));
});

test('restauração: guarda o estado atual, recria o banco numa transação e mantém as sessões', async () => {
    const nome = gravarBackup('estagiarios_diario_2026-11-10_030000.dump');
    // como num banco real, as migrações já aplicadas estão registradas (a restauração roda as pendentes)
    await amb.sql('CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const arquivo of fs.readdirSync(path.join(__dirname, '../db/migrations')).filter((n) => n.endsWith('.sql'))) {
        await amb.sql('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [arquivo]);
    }
    let sqlRestaurado = '';
    backups.usarExecutor(async (programa, args) => {
        if (programa === 'psql') sqlRestaurado = fs.readFileSync(args[args.indexOf('-f') + 1], 'utf8');
        return executorFalso(programa, args);
    });
    try {
        await amb.pedir(`/professor/administracao/backups/${nome}/restaurar`, { como: admin, corpo: { confirmacao: 'restaurar' } });
    } finally {
        backups.usarExecutor(executorFalso);
    }
    const mensagem = amb.flash(admin).message;
    assert.match(mensagem, /Banco restaurado de estagiarios_diario_2026-11-10_030000\.dump: \d+ usuários e \d+ estagiários/);
    assert.match(mensagem, /estado anterior foi guardado em estagiarios_antes-da-restauracao_/);
    assert.ok(arquivosDaPasta().some((n) => /^estagiarios_antes-da-restauracao_.*\.dump$/.test(n)));

    // ordem: confere o arquivo, guarda o estado atual e só então restaura
    const programas = chamadas.map((c) => c[0]);
    assert.ok(programas.indexOf('pg_dump') < programas.indexOf('psql'));
    const psql = chamadas.find((c) => c[0] === 'psql');
    assert.ok(psql.includes('--single-transaction'));
    assert.ok(psql.includes('ON_ERROR_STOP=1'));
    assert.match(sqlRestaurado, /^SET client_min_messages TO warning;\nDROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n/);
    assert.equal(sqlRestaurado.match(/CREATE SCHEMA public;/g).length, 1);
    // a tabela de sessões existe depois da restauração
    assert.equal((await amb.sql("SELECT to_regclass('public.session') IS NOT NULL AS existe"))[0].existe, true);
});

test('falha no psql: a mensagem diz que nada mudou', async () => {
    const nome = gravarBackup('estagiarios_diario_2026-11-10_030000.dump');
    backups.usarExecutor(async (programa, args) => {
        if (programa === 'psql') throw Object.assign(new Error('psql falhou'), { codigo: 'falha_programa' });
        return executorFalso(programa, args);
    });
    try {
        await amb.pedir(`/professor/administracao/backups/${nome}/restaurar`, { como: admin, corpo: { confirmacao: 'RESTAURAR' } });
    } finally {
        backups.usarExecutor(executorFalso);
    }
    assert.match(amb.flash(admin).message, /A restauração falhou e foi desfeita: o banco não foi alterado/);
});

test('sem a pasta de backups, a tela avisa e não oferece o botão', async () => {
    process.env.BACKUP_DIR = path.join(dir, 'nao-existe');
    const html = await pagina();
    assert.match(html, /Backups indisponíveis/);
    assert.doesNotMatch(html, /Fazer backup agora<\/button>/);
});
