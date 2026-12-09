// Assistentes de IA: sem MCP_HABILITADO=true nada do MCP fica exposto, e a
// configuração recusa um APP_URL que não sirva de emissor do OAuth.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { configuracaoMcp } = require('../src/mcp/config');

let amb;
before(async () => {
    delete process.env.MCP_HABILITADO;
    amb = await criarAmbiente();
    await amb.semear();
});
after(async () => { await amb.fechar(); });

test('desligado: rotas do MCP e do OAuth não existem e o perfil não mostra o atalho', async () => {
    for (const rota of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp',
        '/authorize', '/oauth/consentimento', '/conta/assistentes']) {
        assert.equal((await amb.pedir(rota, { como: PESSOAS.ana })).status, 404, rota);
    }
    assert.equal((await amb.pedir('/mcp', { corpo: {} })).status, 404);
    assert.doesNotMatch(await (await amb.pedir('/perfil', { como: PESSOAS.ana })).text(), /Assistentes conectados/);
    assert.doesNotMatch(await (await amb.pedir('/aluno/dashboard', { como: PESSOAS.ana })).text(), /conta\/assistentes/);
});

test('configuração: APP_URL precisa ser o endereço do site, sem caminho', () => {
    const anterior = { ...process.env };
    try {
        process.env.MCP_HABILITADO = 'true';
        process.env.APP_URL = 'https://estagios.exemplo.br/';
        const config = configuracaoMcp();
        assert.equal(config.recurso.href, 'https://estagios.exemplo.br/mcp');
        process.env.APP_URL = 'https://estagios.exemplo.br/app';
        assert.throws(() => configuracaoMcp(), /sem caminho/);
        process.env.APP_URL = '';
        assert.throws(() => configuracaoMcp(), /exige APP_URL/);
        process.env.MCP_HABILITADO = 'false';
        assert.equal(configuracaoMcp(), null);
    } finally {
        process.env = anterior;
    }
});
