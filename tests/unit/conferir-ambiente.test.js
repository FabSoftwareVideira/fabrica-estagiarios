// Conferência das variáveis de ambiente antes de subir na produção/homologação.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conferirAmbiente, conferirOuAvisar } = require('../../src/config/conferirAmbiente');

const PRODUCAO = {
    APP_ENV: 'production', SESSION_SECRET: 'a'.repeat(64),
    POSTGRES_USER: 'app', POSTGRES_PASSWORD: 'S3nhaForte', POSTGRES_DB: 'estagios',
    APP_URL: 'https://estagios.exemplo.br',
    GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'segredo', GOOGLE_CALLBACK_URL: 'https://estagios.exemplo.br/auth/google/callback',
    SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '587', SMTP_USER: 'nao-responda@ifc.edu.br', SMTP_PASS: 'xxxx',
};
const HOMOLOGACAO = { ...PRODUCAO, HOMOLOGACAO: '1', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' };
const erros = (env) => conferirAmbiente(env).erros.join('\n');

test('em desenvolvimento não confere nada', () => {
    assert.deepEqual(conferirAmbiente({ APP_ENV: 'development' }), { erros: [], avisos: [] });
    assert.deepEqual(conferirAmbiente({}), { erros: [], avisos: [] });
});

test('produção e homologação completas sobem', () => {
    assert.deepEqual(conferirAmbiente(PRODUCAO), { erros: [], avisos: [] });
    // na homologação os e-mails vão para o Mailpit: SMTP_* não é exigido
    assert.deepEqual(conferirAmbiente(HOMOLOGACAO), { erros: [], avisos: [] });
});

test('variável obrigatória faltando impede a subida', () => {
    for (const nome of ['SESSION_SECRET', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'APP_URL',
        'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
        assert.match(erros({ ...PRODUCAO, [nome]: '' }), new RegExp(`${nome} não foi definida`), nome);
        const semNada = { ...PRODUCAO };
        delete semNada[nome];
        assert.match(erros(semNada), new RegExp(nome), nome);
    }
    assert.match(erros({ ...HOMOLOGACAO, APP_URL: undefined }), /APP_URL não foi definida/);
});

test('valores de exemplo e formatos inválidos', () => {
    assert.match(erros({ ...PRODUCAO, SESSION_SECRET: 'sua-chave-secreta-aqui' }), /valor de exemplo/);
    assert.match(erros({ ...PRODUCAO, SESSION_SECRET: 'curta' }), /curta demais/);
    assert.match(erros({ ...PRODUCAO, APP_URL: 'estagios.exemplo.br' }), /não é um endereço válido/);
    assert.match(erros({ ...PRODUCAO, APP_URL: 'http://estagios.exemplo.br' }), /precisa usar https/);
    assert.match(erros({ ...PRODUCAO, APP_URL: 'https://estagios.exemplo.br/sistema' }), /sem caminho/);
    assert.match(erros({ ...PRODUCAO, GOOGLE_CALLBACK_URL: 'https://estagios.exemplo.br/login' }), /terminar em \/auth\/google\/callback/);
    assert.match(erros({ ...PRODUCAO, GOOGLE_CALLBACK_URL: 'https://outro.exemplo.br/auth/google/callback' }), /não é do mesmo endereço de APP_URL/);
    assert.match(erros({ ...PRODUCAO, SMTP_PORT: 'abc' }), /SMTP_PORT deve ser um número/);
    assert.match(erros({ ...PRODUCAO, MCP_HABILITADO: 'sim' }), /MCP_HABILITADO deve ser true ou false/);
});

test('avisos não impedem a subida', () => {
    const { erros: e, avisos } = conferirAmbiente({ ...PRODUCAO, APP_URL: 'https://estagios.exemplo.br/', POSTGRES_PASSWORD: 'changeme', BACKUP_HORA: '3h', BACKUP_RETENCAO_DIAS: 'dez' });
    assert.deepEqual(e, []);
    assert.equal(avisos.length, 4);
    assert.match(avisos.join('\n'), /termina com barra/);
});

test('o log diz o ambiente e lista o que corrigir', () => {
    const linhas = [];
    const saida = { error: (l) => linhas.push(l), warn: (l) => linhas.push(l) };
    assert.equal(conferirOuAvisar('migrations', { ...HOMOLOGACAO, APP_URL: '' }, saida), false);
    assert.match(linhas[0], /\[migrations\] a versão não vai subir: corrija as variáveis de ambiente da homologação/);
    assert.match(linhas[1], /APP_URL não foi definida/);
    assert.equal(conferirOuAvisar('server', PRODUCAO, saida), true);
});
