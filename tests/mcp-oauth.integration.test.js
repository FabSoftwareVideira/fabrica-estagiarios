// Assistentes de IA: OAuth 2.1 do servidor MCP (registro dinâmico, consentimento
// com o login do sistema, PKCE, tokens de uso único e revogação).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAssistente, RECURSO, REDIRECT, pkce } = require('./helpers/mcp');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');

let amb;
let ia;
const { ana, orientadora } = PESSOAS;

// o Google responde como se Ana tivesse entrado
const fetchReal = globalThis.fetch;
globalThis.fetch = async (endereco, opcoes) => {
    const url = String(endereco);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 't' });
    if (url.startsWith('https://openidconnect.googleapis.com/')) return Response.json({ sub: 'g-ana', email: 'ana@estudante.test', email_verified: true, name: 'Ana Andrade' });
    return fetchReal(endereco, opcoes);
};

before(async () => {
    amb = await criarAmbiente({ antesDasRotas() {
        Object.assign(process.env, { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', GOOGLE_CALLBACK_URL: 'https://estagios.example.test/auth/google/callback' });
    } });
    ia = criarAssistente(amb);
});
beforeEach(async () => {
    await amb.semear();
    await amb.sql('DELETE FROM mcp_clientes');
});
after(async () => { await amb.fechar(); globalThis.fetch = fetchReal; });

test('metadados OAuth anunciam o servidor de autorização e o recurso /mcp', async () => {
    const recurso = await ia.json('/.well-known/oauth-protected-resource/mcp', { metodo: 'GET' });
    assert.equal(recurso.status, 200);
    assert.equal(recurso.dados.resource, RECURSO);
    assert.deepEqual(recurso.dados.scopes_supported, ['estagio:leitura']);

    const as = await ia.json('/.well-known/oauth-authorization-server', { metodo: 'GET' });
    assert.equal(as.status, 200);
    assert.equal(as.dados.authorization_endpoint, 'http://localhost/authorize');
    assert.equal(as.dados.token_endpoint, 'http://localhost/token');
    assert.equal(as.dados.registration_endpoint, 'http://localhost/register');
    assert.deepEqual(as.dados.code_challenge_methods_supported, ['S256']);
});

test('/mcp sem token responde 401 e aponta os metadados do recurso', async () => {
    const r = await ia.rpc(undefined, 'tools/list');
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate'), /resource_metadata="http:\/\/localhost\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.equal((await ia.rpc('token-inventado', 'tools/list')).status, 401);
});

test('registro dinâmico grava o assistente; o segredo dos tokens nunca fica em texto no banco', async () => {
    const { cliente, tokens } = await ia.conectar(ana);
    assert.ok(cliente.client_id);
    assert.equal(tokens.token_type, 'Bearer');
    assert.equal(tokens.expires_in, 3600);
    assert.equal(tokens.scope, 'estagio:leitura');
    const guardados = await amb.sql('SELECT token_hash FROM mcp_tokens');
    assert.equal(guardados.length, 2);
    for (const { token_hash: hash } of guardados) {
        assert.notEqual(hash, tokens.access_token);
        assert.notEqual(hash, tokens.refresh_token);
    }
});

test('/authorize leva à tela de consentimento; sem login, passa pelo Google e volta', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: pkce().desafio });
    assert.match(local, /^\/oauth\/consentimento\?/);

    // sem login: vai ao Google e, na volta, cai de novo na mesma tela de consentimento
    const anonimo = await amb.pedir(local, { sessao: 'visitante' });
    assert.match(anonimo.local, /^https:\/\/accounts\.google\.com\//);
    const state = new URL(anonimo.local).searchParams.get('state');
    const volta = await amb.pedir(`/auth/google/callback?code=c&state=${state}`, { sessao: 'visitante' });
    assert.equal(volta.local, local);
    assert.equal(amb.sessoes.get('visitante').user.id, ana);

    const tela = await amb.pedir(local, { como: ana });
    assert.equal(tela.status, 200);
    const html = await tela.text();
    assert.match(html, /Conectar Assistente de Teste ao seu estágio\?/);
    assert.match(html, /value="permitir"/);
    // o formulário só posta para o próprio sistema: a volta ao assistente é por navegação
    // (meta refresh), que não passa pela form-action, nem quando o retorno repassa a outro domínio
    assert.doesNotMatch(tela.headers.get('content-security-policy') || '', /assistente\.test/);
    const aoPermitir = await amb.pedir('/oauth/consentimento', { como: ana, corpo: { ...ia.camposDe(local), decisao: 'permitir' } });
    assert.equal(aoPermitir.status, 200);
    const pagina = await aoPermitir.clone().text();
    assert.match(pagina, /<meta http-equiv="refresh" content="0;url=https:\/\/assistente\.test\/callback\?code=/);
    assert.match(pagina, /<meta name="referrer" content="no-referrer">/);
    const destino = await ia.destinoDe(aoPermitir);
    assert.ok(destino.searchParams.get('code'));
    assert.equal(destino.searchParams.get('state'), 'estado-1');
});

test('pedido com redirect_uri, recurso ou PKCE estranhos é recusado', async () => {
    const cliente = await ia.registrar();
    const { desafio } = pkce();
    const outroRecurso = await ia.pedirAutorizacao(cliente, { desafio, resource: 'https://outro.test/mcp' });
    assert.match(outroRecurso.local, /^https:\/\/assistente\.test\/callback\?error=invalid_target/);

    const { local } = await ia.pedirAutorizacao(cliente, { desafio });
    const campos = ia.camposDe(local);
    const forjado = await amb.pedir('/oauth/consentimento', { como: ana, corpo: { ...campos, redirect_uri: 'https://ladrao.test/cb', decisao: 'permitir' } });
    assert.equal(forjado.status, 400);
    const semDesafio = await amb.pedir('/oauth/consentimento', { como: ana, corpo: { ...campos, code_challenge: 'curto', decisao: 'permitir' } });
    assert.equal(semDesafio.status, 400);
    assert.equal((await amb.sql('SELECT * FROM mcp_conexoes')).length, 0);
});

test('negar devolve access_denied ao assistente, com o state', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: pkce().desafio, state: 'abc' });
    const r = await amb.pedir('/oauth/consentimento', { como: ana, corpo: { ...ia.camposDe(local), decisao: 'negar' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const destino = await ia.destinoDe(r);
    assert.equal(destino.origin + destino.pathname, REDIRECT);
    assert.equal(destino.searchParams.get('error'), 'access_denied');
    assert.equal(destino.searchParams.get('state'), 'abc');
    assert.equal(destino.searchParams.get('code'), null);
});

test('professor vê que a consulta é só para estudantes e não consegue autorizar', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: pkce().desafio });
    const tela = await amb.pedir(local, { como: orientadora });
    assert.match(await tela.text(), /Disponível só para estudantes/);
    const r = await amb.pedir('/oauth/consentimento', { como: orientadora, corpo: { ...ia.camposDe(local), decisao: 'permitir' } });
    assert.equal((await ia.destinoDe(r)).searchParams.get('error'), 'access_denied');
    assert.equal((await amb.sql('SELECT * FROM mcp_conexoes')).length, 0);
});

test('PKCE errado não troca o código; código reutilizado revoga a conexão', async () => {
    const cliente = await ia.registrar();
    const { verificador, desafio } = pkce();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio });
    const r = await amb.pedir('/oauth/consentimento', { como: ana, corpo: { ...ia.camposDe(local), decisao: 'permitir' } });
    const codigo = (await ia.destinoDe(r)).searchParams.get('code');
    const trocar = (v) => ia.json('/token', { form: { grant_type: 'authorization_code', code: codigo, code_verifier: v, client_id: cliente.client_id, redirect_uri: REDIRECT } });

    const errado = await trocar(pkce().verificador);
    assert.equal(errado.status, 400);
    assert.equal(errado.dados.error, 'invalid_grant');

    const certo = await trocar(verificador);
    assert.equal(certo.status, 200);
    assert.equal((await ia.rpc(certo.dados.access_token, 'tools/list')).status, 200);

    const repetido = await trocar(verificador);
    assert.equal(repetido.status, 400);
    // reapresentar um código já usado indica vazamento: tudo o que ele gerou deixa de valer
    assert.equal((await ia.rpc(certo.dados.access_token, 'tools/list')).status, 401);
});

test('token de renovação é trocado a cada uso; reapresentar o antigo derruba a conexão', async () => {
    const { cliente, tokens } = await ia.conectar(ana);
    const renovar = (rt) => ia.json('/token', { form: { grant_type: 'refresh_token', refresh_token: rt, client_id: cliente.client_id } });

    const novo = await renovar(tokens.refresh_token);
    assert.equal(novo.status, 200);
    assert.notEqual(novo.dados.refresh_token, tokens.refresh_token);
    assert.equal((await ia.rpc(novo.dados.access_token, 'tools/list')).status, 200);

    const reuso = await renovar(tokens.refresh_token);
    assert.equal(reuso.status, 400);
    assert.equal((await ia.rpc(novo.dados.access_token, 'tools/list')).status, 401);
    assert.equal((await renovar(novo.dados.refresh_token)).status, 400);
});

test('token expirado não vale', async () => {
    const { tokens } = await ia.conectar(ana);
    await amb.sql("UPDATE mcp_tokens SET expira_em = NOW() - INTERVAL '1 minute' WHERE tipo = 'acesso'");
    assert.equal((await ia.rpc(tokens.access_token, 'tools/list')).status, 401);
});

test('conta desativada perde o acesso e a conexão é revogada', async () => {
    const { tokens } = await ia.conectar(ana);
    await amb.sql('UPDATE usuarios SET ativo = false WHERE id = $1', [ana]);
    assert.equal((await ia.rpc(tokens.access_token, 'tools/list')).status, 401);
    await amb.sql('UPDATE usuarios SET ativo = true WHERE id = $1', [ana]);
    assert.equal((await ia.rpc(tokens.access_token, 'tools/list')).status, 401);
});

test('o estudante vê e desconecta os assistentes; o assistente também pode revogar', async () => {
    const { tokens } = await ia.conectar(ana);
    const tela = await amb.pedir('/conta/assistentes', { como: ana });
    assert.equal(tela.status, 200);
    const html = await tela.text();
    assert.match(html, /Assistente de Teste/);
    // com conexão: a dúvida "desconectar tira do assistente?" fica à mão, recolhida
    assert.match(html, /Desconectar também tira o conector/);
    assert.match(html, /href="https:\/\/claude\.ai\/customize\/connectors"/);
    assert.match(html, /id="endereco-mcp" value="http:\/\/localhost\/mcp"/);
    assert.match(html, /data-copiar="http:\/\/localhost\/mcp"/);
    assert.match(html, /Modo desenvolvedor/);
    assert.match(html, /Abrir o Gemini/);
    assert.match(html, /gemini mcp add --transport http estagio http:\/\/localhost\/mcp/);
    assert.match(html, /href="https:\/\/chatgpt\.com\/settings\/connectors"/);
    // em localhost o claude.ai não alcança o servidor: sem o botão
    assert.doesNotMatch(html, /add-custom-connector/);
    assert.match(html, /claude mcp add --transport http estagio http:\/\/localhost\/mcp/);
    assert.match(await (await amb.pedir('/perfil', { como: ana })).text(), /Conectar e ver\s+assistentes/);

    const [{ id }] = await amb.sql('SELECT id FROM mcp_conexoes WHERE usuario_id = $1', [ana]);
    // outra pessoa não revoga a conexão de Ana
    await amb.pedir(`/conta/assistentes/${id}/revogar`, { como: PESSOAS.bruno, corpo: {} });
    assert.equal((await ia.rpc(tokens.access_token, 'tools/list')).status, 200);

    const r = await amb.pedir(`/conta/assistentes/${id}/revogar`, { como: ana, corpo: {} });
    assert.equal(r.local, '/conta/assistentes?desconectado=1');
    assert.equal((await ia.rpc(tokens.access_token, 'tools/list')).status, 401);
    // sem conexões, o aviso de remover no assistente continua aparecendo
    const depois = await (await amb.pedir(r.local, { como: ana })).text();
    assert.doesNotMatch(depois, /Assistente de Teste/);
    assert.match(depois, /Falta remover o conector no assistente/);
    assert.match(depois, /Conectores do ChatGPT/);
    assert.doesNotMatch(await (await amb.pedir('/conta/assistentes', { como: ana })).text(), /Falta remover o conector/);

    const segunda = await ia.conectar(ana);
    const revogado = await ia.json('/revoke', { form: { token: segunda.tokens.refresh_token, client_id: segunda.cliente.client_id } });
    assert.equal(revogado.status, 200);
    assert.equal((await ia.rpc(segunda.tokens.access_token, 'tools/list')).status, 401);
});

test('professor não abre a tela de assistentes conectados', async () => {
    assert.equal((await amb.pedir('/conta/assistentes', { como: orientadora })).status, 404);
    assert.equal((await amb.pedir('/conta/assistentes')).local, '/login');
});

test('menu da conta leva aos assistentes de IA de qualquer tela, só para quem pode conectar', async () => {
    const itemDoMenu = /href="\/conta\/assistentes" class="nav-user-item"/;
    assert.match(await (await amb.pedir('/aluno/dashboard', { como: ana })).text(), itemDoMenu);
    // equipe desligada neste arquivo: professor não vê o item
    assert.doesNotMatch(await (await amb.pedir('/professor/dashboard', { como: orientadora })).text(), itemDoMenu);
});
