// Homologação (HOMOLOGACAO=1): importar o backup da produção, anonimizar ao
// restaurar, prender os e-mails no Mailpit e avisar que é ambiente de testes.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const backups = require('../src/services/backups');
const { REGRAS, MANTIDAS, APAGADAS, sqlAnonimizacao } = require('../src/services/anonimizacao');
const { obterConfiguracaoEmail } = require('../src/services/email');
const { cabecalhosSeguranca } = require('../src/middleware/seguranca');

let amb;
let dir;
let sqlRestaurado;
const { admin, servidora, orientadora, supervisor, externo, ana, bruno, carla } = PESSOAS;
const ROTA = '/professor/administracao/backups';

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => {
    await amb.semear();
    process.env.HOMOLOGACAO = '1';
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'homologacao-'));
    process.env.BACKUP_DIR = dir;
    sqlRestaurado = '';
    backups.usarExecutor(async (programa, args) => {
        const arquivo = (args.find((a) => a.startsWith('--file=')) || '').slice(7);
        if (arquivo) fs.writeFileSync(arquivo, 'PGDMP');
        if (programa === 'psql') sqlRestaurado = fs.readFileSync(args[args.indexOf('-f') + 1], 'utf8');
        if (args[0] === '--list' && !fs.readFileSync(args[1], 'utf8').startsWith('PGDMP')) throw new Error('formato desconhecido');
        return args[0] === '--list' ? '1; 1 1 TABLE public usuarios x\n2; 1 1 TABLE public alunos x\n' : '';
    });
});
after(async () => {
    backups.usarExecutor(null);
    delete process.env.HOMOLOGACAO;
    delete process.env.BACKUP_DIR;
    await amb.fechar();
});

const enviar = (corpo, como = admin) => fetch(amb.url + ROTA + '/importar', {
    method: 'POST', redirect: 'manual', headers: { 'x-usuario': String(como), 'Content-Type': 'application/octet-stream' }, body: corpo,
});

test('toda coluna de texto, JSON ou arquivo está classificada na anonimização', async () => {
    const colunas = await amb.sql(`SELECT table_name AS t, column_name AS c FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name NOT IN ('session', 'schema_migrations')
          AND data_type IN ('text', 'character varying', 'character', 'json', 'jsonb', 'bytea', 'ARRAY')`);
    const faltam = colunas.filter(({ t, c }) => !APAGADAS.includes(t) && !(REGRAS[t] && c in REGRAS[t]) && !(MANTIDAS[t] || []).includes(c));
    assert.deepEqual(faltam, []);
});

test('anonimiza pessoas, documentos e textos; mantém contas do campus, vínculos e prazos', async () => {
    await amb.sql("UPDATE usuarios SET google_id = 'g' || id, avatar_url = 'https://foto' || id");
    await amb.sql("UPDATE professores SET cpf = '52998224725'");
    await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Maria da Horta', '52998224725'), ('Agro Vale Ltda', '11222333000181')");
    await amb.sql("INSERT INTO estagios_rascunhos (dados, criado_por, atualizado_por, aluno_id, enviado_em) VALUES ($1::jsonb, $2, $2, $2, NOW())",
        [JSON.stringify({ nome: 'Carla Costa', email: 'carla@estudante.test', supervisor_cpf: '529', orientador_id: '12' }), carla]);
    await amb.sql("INSERT INTO cadastros_rascunhos (email, dados) VALUES ('fulano@gmail.test', '{\"nome\":\"Fulano\"}') ON CONFLICT DO NOTHING");
    await amb.sql("INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados, arquivo, arquivo_nome) VALUES ($1, 0, 'pdf', 'enviado', $2::jsonb, 'segredo'::bytea, 'bruno.pdf')",
        [bruno, JSON.stringify({ area: 'Horta da Maria', data: '2026-10-05', opcao: 'otimo', cpf: '52998224725', lista: [{ nome: 'João Silva', horas: '4' }] })]);
    const antes = await amb.sql('SELECT usuario_id, status, orientador_id, supervisor_id, relatorio_atualizado_em FROM alunos ORDER BY 1');

    await amb.db.exec(sqlAnonimizacao());

    const pessoas = Object.fromEntries((await amb.sql('SELECT id, nome, email, google_id, avatar_url FROM usuarios')).map((u) => [u.id, u]));
    assert.deepEqual(pessoas[ana], { id: ana, nome: `Estudante ${ana}`, email: `pessoa${ana}@exemplo.test`, google_id: null, avatar_url: null });
    assert.equal(pessoas[externo].nome, `Supervisor externo ${externo}`);
    assert.deepEqual(pessoas[orientadora], { id: orientadora, nome: 'Olga Orientadora', email: 'orientadora@ifc.edu.br', google_id: `g${orientadora}`, avatar_url: null });
    assert.deepEqual(await amb.sql('SELECT usuario_id, status, orientador_id, supervisor_id, relatorio_atualizado_em FROM alunos ORDER BY 1'), antes);
    assert.equal((await amb.sql('SELECT cpf FROM professores WHERE usuario_id = $1', [supervisor]))[0].cpf, null);
    const [pedido] = await amb.sql('SELECT dados FROM estagios_rascunhos WHERE aluno_id = $1', [carla]);
    assert.deepEqual(pedido.dados, { orientador_id: '12' });
    const [rel] = await amb.sql("SELECT dados, convert_from(arquivo, 'UTF8') AS arquivo, arquivo_nome FROM relatorios WHERE aluno_id = $1", [bruno]);
    assert.deepEqual(rel.dados, { area: 'Texto de teste', data: '2026-10-05', opcao: 'otimo', cpf: 'Texto de teste', lista: [{ nome: 'Texto de teste', horas: '4' }] });
    assert.match(rel.arquivo, /^%PDF-1\.4\n/);

    // nada do que era pessoal sobra em nenhuma tabela
    for (const tabela of Object.keys(REGRAS)) {
        const texto = JSON.stringify(await amb.sql(`SELECT to_jsonb(x) AS linha FROM ${tabela} x`));
        assert.doesNotMatch(texto, /Ana Andrade|Elisa|Carla|Bruno|Fulano|estudante\.test|gmail|2024001|52998224725|11222333000181|Maria|Agro Vale|Manejo do pomar/, tabela);
    }
});

test('importa o arquivo, restaura anonimizando e apaga o original', async () => {
    const html = await (await amb.pedir(ROTA, { como: admin })).text();
    assert.match(html, /Importar backup da produção/);
    assert.match(html, /Homologação · ambiente de testes/);

    const r = await enviar('PGDMP dados reais');
    assert.deepEqual(await r.json(), { ok: true });
    const [nome] = fs.readdirSync(dir);
    assert.match(nome, /^importado_.*\.dump$/);
    assert.equal(fs.readFileSync(path.join(dir, nome), 'utf8'), 'PGDMP dados reais');

    await backups.restaurar(nome);
    assert.match(sqlRestaurado, /DROP SCHEMA IF EXISTS public CASCADE;[\s\S]*pg_temp\.anonimizar/);
    assert.equal(fs.existsSync(path.join(dir, nome)), false);
});

test('recusa arquivo inválido, vazio ou grande demais, sem deixar restos', async (t) => {
    t.mock.method(console, 'error', () => {});
    assert.match((await (await enviar('planilha qualquer')).json()).mensagem, /não é um backup/);
    assert.match((await (await enviar('')).json()).mensagem, /vazio/);
    await assert.rejects(backups.importar(Readable.from([Buffer.alloc(20)]), { limite: 10 }), /passa de 10 B/);
    assert.deepEqual(fs.readdirSync(dir), []);
});

test('só o administrador importa, e só na homologação; na produção nada é anonimizado', async () => {
    assert.equal((await enviar('PGDMP', servidora)).status, 302);
    delete process.env.HOMOLOGACAO;
    assert.equal((await enviar('PGDMP')).status, 404);
    assert.deepEqual(fs.readdirSync(dir), []);
    const html = await (await amb.pedir(ROTA, { como: admin })).text();
    assert.doesNotMatch(html, /Importar backup|Homologação/);
    fs.writeFileSync(path.join(dir, 'importado_x.dump'), 'PGDMP');
    await backups.restaurar('importado_x.dump');
    assert.doesNotMatch(sqlRestaurado, /anonimizar/);
    assert.ok(fs.existsSync(path.join(dir, 'importado_x.dump')));
});

test('e-mails vão para o Mailpit mesmo com o SMTP da produção configurado; buscadores bloqueados', () => {
    const anterior = { ...process.env };
    Object.assign(process.env, { APP_ENV: 'production', SMTP_HOST: 'smtp.real.test', SMTP_USER: 'u', SMTP_PASS: 'p', APP_URL: 'https://h.test' });
    const cabecalhos = () => { const h = {}; cabecalhosSeguranca()({}, { setHeader: (n, v) => { h[n] = v; } }, () => {}); return h; };
    try {
        const { transporte } = obterConfiguracaoEmail();
        assert.equal(transporte.options.host, 'mailpit-homologacao');
        assert.equal(transporte.options.auth, undefined);
        assert.match(cabecalhos()['X-Robots-Tag'], /noindex/);
        delete process.env.HOMOLOGACAO;
        assert.equal(obterConfiguracaoEmail().transporte.options.host, 'smtp.real.test');
        assert.equal(cabecalhos()['X-Robots-Tag'], undefined);
    } finally {
        for (const k of ['APP_ENV', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'APP_URL']) {
            if (anterior[k] === undefined) delete process.env[k]; else process.env[k] = anterior[k];
        }
    }
});

test('e-mails de teste: administrador e setor abrem o Mailpit pelo sistema, sem repassar a sessão', async (t) => {
    const http = require('node:http');
    const mailpit = require('../src/controllers/professor/mailpit');
    const rota = '/professor/administracao/mailpit';
    const recebidos = [];
    const falso = http.createServer((req, res) => {
        let corpo = '';
        req.on('data', (parte) => { corpo += parte; }).on('end', () => {
            recebidos.push({ metodo: req.method, url: req.url, headers: req.headers, corpo });
            res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'self'" }).end('tela do mailpit');
        });
    }).listen(0, '127.0.0.1');
    await new Promise((pronto) => falso.once('listening', pronto));
    const original = { ...mailpit.destino };
    t.after(() => Object.assign(mailpit.destino, original));
    Object.assign(mailpit.destino, { host: '127.0.0.1', port: falso.address().port });

    assert.equal((await amb.pedir(rota, { como: admin })).local, `${rota}/`);
    for (const como of [admin, servidora]) {
        assert.match(await (await amb.pedir('/professor/administracao', { como })).text(), /E-mails de teste/);
        assert.equal(await (await amb.pedir(`${rota}/?q=banca`, { como })).text(), 'tela do mailpit');
    }
    // marcar como lida e apagar: o JSON chega inteiro
    await fetch(`${amb.url}${rota}/api/v1/messages`, { method: 'PUT', body: '{"IDs":["a","b"],"Read":true}',
        headers: { 'x-usuario': String(servidora), 'Content-Type': 'application/json', Cookie: 'connect.sid=segredo' } });
    const ultimo = recebidos.at(-1);
    assert.deepEqual([ultimo.metodo, ultimo.url, ultimo.corpo], ['PUT', `${rota}/api/v1/messages`, '{"IDs":["a","b"],"Read":true}']);
    assert.equal(ultimo.headers.cookie, undefined);
    assert.match(ultimo.headers.authorization, /^Basic /);

    const total = recebidos.length;
    for (const como of [orientadora, externo, ana, undefined]) assert.equal((await amb.pedir(`${rota}/`, { como })).status, 302);
    delete process.env.HOMOLOGACAO;
    assert.equal((await amb.pedir(`${rota}/`, { como: admin })).status, 404);
    assert.doesNotMatch(await (await amb.pedir('/professor/administracao', { como: admin })).text(), /E-mails de teste/);
    assert.equal(recebidos.length, total);

    process.env.HOMOLOGACAO = '1';
    t.mock.method(console, 'error', () => {});
    falso.closeAllConnections();
    await new Promise((fim) => falso.close(fim));
    assert.equal((await amb.pedir(`${rota}/`, { como: admin })).status, 502);
});
