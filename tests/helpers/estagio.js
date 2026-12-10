// Banco em memória, rotas e pessoas dos testes estagio-*.integration.test.js.
// Cada arquivo chama prepararEstagio() uma vez; cada teste roda numa transação desfeita no fim.
const { before, after, beforeEach, afterEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const express = require('express');
const { pool } = require('../../src/config/database');
const { adaptarCorpo } = require('./concedenteDeTeste');

let db, server, url;
const banco = {
    query: consultar,
    connect: async () => ({
        async query(sql, params) {
            if (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i.test(sql)) return { rows: [], rowCount: 0 };
            return consultar(sql, params);
        },
        release() {},
    }),
};
async function consultar(sql, params) {
    // PGlite é uma instância isolada; advisory locks são exercitados com mocks abaixo.
    if (/pg_(try_advisory_lock|advisory_unlock)/.test(sql)) return { rows: [{ adquirido: true }] };
    const r = await db.query(sql, params);
    return { ...r, rowCount: r.affectedRows ?? r.rows.length };
}
const logger = { log() {}, error() {} };
const raiz = path.join(__dirname, '../..');

function prepararEstagio() {
    before(async () => {
        db = new PGlite();
        await db.exec(fs.readFileSync(path.join(raiz, 'db/init.sql'), 'utf8'));
        for (const nome of fs.readdirSync(path.join(raiz, 'db/migrations')).sort().filter((n) => Number(n.slice(0, 3)) > 10)) {
            await db.exec(fs.readFileSync(path.join(raiz, 'db/migrations', nome), 'utf8'));
        }
        // Reexecução é segura, inclusive em instalações novas.
        for (const nome of ['016_lembretes_atividades.sql', '017_ficha_supervisor.sql']) {
            await db.exec(fs.readFileSync(path.join(raiz, 'db/migrations', nome), 'utf8'));
        }
        pool.query = consultar;
        pool.connect = banco.connect;
        const app = express();
        app.set('view engine', 'ejs'); app.set('views', path.join(raiz, 'src/views'));
        app.locals.icone = require('../../src/utils/icones').icone;
        Object.assign(app.locals, (({ atributosNota, notaNoCampo }) => ({ atributosNota, notaNoCampo }))(require('../../src/utils/nota')));
        app.locals.dataBr = require('../../src/utils/datas').formatarDataBr;
        app.locals.dataIso = require('../../src/utils/datas').dataParaInput;
        app.use(express.urlencoded({ extended: true }));
        app.use((req, res, next) => {
            const id = Number(req.headers['x-test-user'] || 101);
            req.session = {
                user: { id, nome: id === 101 ? 'Supervisor Teste' : 'Usuário Teste', tipo: req.headers['x-test-type'] || ([1, 11].includes(id) ? 'aluno' : 'professor'), cargo: req.headers['x-test-cargo'] || 'comum', supervisorAprovado: true },
                destroy(callback) { delete this.user; callback(); },
                regenerate(callback) { delete this.user; callback(); },
            };
            next();
        });
        app.use(require('../../src/middleware/auth').attachUser);
        app.use(require('../../src/routes/auth'));
        app.use('/professor', require('../../src/routes/professor'));
        app.use('/acesso', require('../../src/routes/acesso'));
        app.use('/supervisor', require('../../src/routes/supervisor'));
        app.use('/aluno', require('../../src/routes/aluno'));
        server = app.listen(0, '127.0.0.1');
        await new Promise((resolve) => server.once('listening', resolve));
        url = `http://127.0.0.1:${server.address().port}`;
    });
    beforeEach(async () => {
        await db.exec(`BEGIN;
            INSERT INTO usuarios (id,nome,email,tipo,nome_confirmado) VALUES
            (101,'Supervisor Teste','supervisor@example.test','professor',true),
            (102,'Orientador Teste','orientador@example.test','professor',true),
            (103,'Outro Professor','outro@example.test','professor',true),
            (104,'Admin Teste','admin@example.test','professor',true),
            (105,'Supervisor Externo','externo@example.test','professor',true);
            INSERT INTO professores (usuario_id,cargo,aprovado) VALUES
            (101,'comum',true),(102,'comum',true),(103,'comum',true),(104,'admin',true),(105,'supervisor',true);
            INSERT INTO usuarios (id,nome,email,tipo,nome_confirmado)
            SELECT n, 'Estudante ' || n, 'aluno' || n || '@example.test', 'aluno', true FROM generate_series(1,10) n
            ON CONFLICT (id) DO UPDATE SET nome=EXCLUDED.nome, email=EXCLUDED.email, tipo='aluno';
            INSERT INTO usuarios (id,nome,email,tipo,nome_confirmado)
            VALUES (11,'Novo Usuário Externo','novo@example.test','aluno',true)
            ON CONFLICT (id) DO UPDATE SET nome=EXCLUDED.nome,email=EXCLUDED.email,tipo='aluno';
            SELECT setval(pg_get_serial_sequence('usuarios','id'), (SELECT MAX(id) FROM usuarios));
            INSERT INTO alunos (usuario_id,supervisor_id,orientador_id,status,empresa,relatorio_atualizado_em,curso)
            SELECT n,101,102,'em_andamento','Empresa Exemplo',NOW() - INTERVAL '6 days',
                'Curso Técnico de Agropecuária Integrado ao Ensino Médio'
            FROM generate_series(1,10) n;`);
    });
    afterEach(async () => { await db.exec('ROLLBACK'); });
    after(async () => { if (server) await new Promise((resolve) => server.close(resolve)); await db?.close(); await pool.end(); });
}

function emailTeste(enviadas, sendMail) {
    return { banco, logger, configurarEmail: () => ({ remetente: 'estagios@example.test', urlAplicacao: 'https://estagio.example.test',
        transporte: { sendMail: sendMail || (async (mensagem) => { enviadas.push(mensagem); return { accepted: [mensagem.to.address] }; }) } }) };
}

async function requisitar(rota, { user = 101, cargo, tipo, body: corpo, method = 'GET' } = {}) {
    // a empresa informada pelo nome vira a concedente cadastrada (ver helpers/concedenteDeTeste)
    const body = method === 'POST' ? await adaptarCorpo(async (sql, p) => (await db.query(sql, p)).rows, rota, corpo) : corpo;
    const parametros = new URLSearchParams();
    Object.entries(body || {}).forEach(([chave, valor]) => {
        (Array.isArray(valor) ? valor : [valor]).forEach((item) => parametros.append(chave, item));
    });
    return fetch(url + rota, { method, redirect: 'manual', headers: { 'x-test-user': String(user), ...(cargo ? { 'x-test-cargo': cargo } : {}), ...(tipo ? { 'x-test-type': tipo } : {}), ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: body ? parametros : undefined });
}

// dados válidos da FAC
const form = () => ({ empresa: 'Empresa Exemplo', curso: 'Técnico em Informática', periodo: '01/03/2026 a 01/04/2026',
    atividades: 'Desenvolvimento e testes de sistemas.', comentarios: 'Bom desempenho.',
    local_assinatura: 'Videira', data_assinatura: '2026-11-08',
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`nota_${i}`, '8.5'])) });

module.exports = {
    prepararEstagio, requisitar, consultar, emailTeste, form, banco, logger, raiz,
    // o banco só existe depois do before()
    db: { exec: (sql) => db.exec(sql), query: (sql, params) => db.query(sql, params) },
};
