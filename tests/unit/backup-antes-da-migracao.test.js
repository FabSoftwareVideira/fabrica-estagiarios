// No deploy, com migração pendente, o "migrar" guarda um backup antes de mexer no
// banco; se o backup falhar, nenhuma migração é aplicada.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pool } = require('../../src/config/database');
const backups = require('../../src/services/backups');
const { executarMigracoes, backupAntesDeMigrar } = require('../../src/scripts/runMigrations');

const TODAS = fs.readdirSync(path.join(__dirname, '../../db/migrations')).filter((n) => /^\d{3}_.+\.sql$/.test(n)).sort();
let aplicadas;
let comandos;
let conectarOriginal;
let dir;

// banco falso: só registra o que o script pede
function clienteFalso() {
    return {
        async query(sql, params = []) {
            comandos.push(sql.trim().split(/\s+/).slice(0, 3).join(' '));
            if (/SELECT COUNT\(\*\)::int AS total FROM schema_migrations/.test(sql)) return { rows: [{ total: aplicadas.size }] };
            if (/SELECT filename FROM schema_migrations/.test(sql)) return { rows: [...aplicadas].map((filename) => ({ filename })) };
            if (/SELECT 1 FROM schema_migrations WHERE filename/.test(sql)) return { rowCount: aplicadas.has(params[0]) ? 1 : 0, rows: [] };
            if (/INSERT INTO schema_migrations \(filename\) VALUES/.test(sql)) aplicadas.add(params[0]);
            return { rows: [], rowCount: 0 };
        },
        release() {},
    };
}

beforeEach(() => {
    comandos = [];
    conectarOriginal = pool.connect;
    pool.connect = async () => clienteFalso();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-migracao-'));
});
afterEach(() => {
    pool.connect = conectarOriginal;
    backups.usarExecutor(null);
    delete process.env.BACKUP_DIR;
    delete process.env.APP_ENV;
});

test('sem migração pendente, não chama o backup', async () => {
    aplicadas = new Set(TODAS);
    let chamado = false;
    await executarMigracoes({ antes: async () => { chamado = true; } });
    assert.equal(chamado, false);
    assert.ok(!comandos.includes('BEGIN'));
});

test('com migração pendente, o backup vem antes; se falhar, nada é migrado', async () => {
    const ultima = TODAS.at(-1);
    aplicadas = new Set(TODAS.slice(0, -1));
    let recebidas;
    await executarMigracoes({ antes: async (pendentes) => { recebidas = pendentes; comandos.push('BACKUP'); } });
    assert.deepEqual(recebidas, [ultima]);
    assert.ok(comandos.indexOf('BACKUP') < comandos.indexOf('BEGIN'), 'backup antes da migração');
    assert.ok(aplicadas.has(ultima));

    aplicadas = new Set(TODAS.slice(0, -1));
    comandos = [];
    await assert.rejects(executarMigracoes({ antes: async () => { throw new Error('disco cheio'); } }), /disco cheio/);
    assert.ok(!comandos.includes('BEGIN'));
    assert.ok(!aplicadas.has(ultima));
});

test('na produção grava o backup "antes-da-migracao" na pasta de backups', async () => {
    process.env.APP_ENV = 'production';
    process.env.BACKUP_DIR = dir;
    backups.usarExecutor(async (programa, args) => {
        const arquivo = (args.find((a) => a.startsWith('--file=')) || '').slice(7);
        if (programa === 'pg_dump') fs.writeFileSync(arquivo, 'PGDMP conteúdo');
        return '';
    });
    await backupAntesDeMigrar(['048_exemplo.sql']);
    const arquivos = fs.readdirSync(dir).sort();
    assert.equal(arquivos.length, 2);
    assert.match(arquivos[0], /^estagiarios_antes-da-migracao_\d{4}-\d{2}-\d{2}_\d{6}\.dump$/);
    assert.equal(arquivos[1], `${arquivos[0]}.sha256`);
    const [item] = backups.listar();
    assert.equal(item.rotulo, 'Antes de atualizar o banco');
});

test('na produção, sem pasta de backups ou com o pg_dump falhando, o deploy para', async () => {
    process.env.APP_ENV = 'production';
    await assert.rejects(backupAntesDeMigrar(['048_exemplo.sql']), /backup antes das migrações falhou, nada foi migrado: .*BACKUP_DIR/);
    process.env.BACKUP_DIR = dir;
    backups.usarExecutor(async () => { throw new Error('pg_dump: conexão recusada'); });
    await assert.rejects(backupAntesDeMigrar(['048_exemplo.sql']), /conexão recusada/);
    assert.deepEqual(fs.readdirSync(dir), []);
});

test('em desenvolvimento não faz backup', async () => {
    process.env.APP_ENV = 'development';
    backups.usarExecutor(async () => { throw new Error('não deveria chamar'); });
    await backupAntesDeMigrar(['048_exemplo.sql']);
});
