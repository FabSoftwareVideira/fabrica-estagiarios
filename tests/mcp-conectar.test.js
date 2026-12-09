// Links para vincular um assistente de IA (botão do Claude, endereço para o ChatGPT).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { linksDeConexao } = require('../src/mcp/config');

test('em HTTPS público, o botão do Claude abre o conector já preenchido', () => {
    const links = linksDeConexao(new URL('https://estagios.ifc.edu.br/mcp'));
    assert.equal(links.endereco, 'https://estagios.ifc.edu.br/mcp');
    const claude = new URL(links.claude);
    assert.equal(claude.origin + claude.pathname, 'https://claude.ai/customize/connectors');
    assert.equal(claude.searchParams.get('modal'), 'add-custom-connector');
    assert.equal(claude.searchParams.get('connectorName'), 'Estágio IFC Videira');
    assert.equal(claude.searchParams.get('connectorUrl'), 'https://estagios.ifc.edu.br/mcp');
    assert.match(links.claude, /connectorUrl=https%3A%2F%2Festagios\.ifc\.edu\.br%2Fmcp/);
    assert.equal(links.chatgpt, 'https://chatgpt.com/settings/connectors');
    assert.equal(links.gemini, 'https://gemini.google.com/apps');
    assert.equal(links.comandoGeminiCli, 'gemini mcp add --transport http estagio https://estagios.ifc.edu.br/mcp');
    assert.equal(links.comandoClaudeCode, 'claude mcp add --transport http estagio https://estagios.ifc.edu.br/mcp');
});

test('sem botão do Claude onde o claude.ai não alcança: localhost, HTTP ou porta', () => {
    for (const url of ['http://localhost:3000/mcp', 'https://localhost/mcp', 'https://app.localhost/mcp',
        'http://estagios.ifc.edu.br/mcp', 'https://estagios.ifc.edu.br:8443/mcp']) {
        const links = linksDeConexao(new URL(url));
        assert.equal(links.claude, null, url);
        assert.equal(links.endereco, url);
    }
});
