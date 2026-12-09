// Passos do OAuth e chamadas ao /mcp como um assistente de IA faria.
// Carregar este arquivo liga o MCP para o ambiente de testes deste processo.
const crypto = require('node:crypto');

process.env.MCP_HABILITADO = 'true';
process.env.APP_URL = 'http://localhost';

const RECURSO = 'http://localhost/mcp';
const REDIRECT = 'https://assistente.test/callback';

const pkce = () => {
    const verificador = crypto.randomBytes(32).toString('base64url');
    return { verificador, desafio: crypto.createHash('sha256').update(verificador).digest('base64url') };
};

function criarAssistente(amb) {
    async function json(rota, { corpo, form, token, metodo = 'POST', headers = {} } = {}) {
        const h = { ...headers };
        let body;
        if (corpo) { h['content-type'] = 'application/json'; body = JSON.stringify(corpo); }
        if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form); }
        if (token) h.authorization = `Bearer ${token}`;
        const resposta = await fetch(amb.url + rota, { method: metodo, headers: h, body, redirect: 'manual' });
        const texto = await resposta.text();
        let dados = null;
        try { dados = JSON.parse(texto); } catch { dados = texto; }
        return { status: resposta.status, dados, headers: resposta.headers };
    }

    async function registrar(extra = {}) {
        const { status, dados } = await json('/register', {
            corpo: { client_name: 'Assistente de Teste', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none',
                grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], ...extra },
        });
        if (status !== 201) throw new Error(`registro falhou: ${status} ${JSON.stringify(dados)}`);
        return dados;
    }

    // /authorize → tela de consentimento (URL relativa com o pedido)
    async function pedirAutorizacao(cliente, { desafio, state = 'estado-1', resource = RECURSO } = {}) {
        const consulta = new URLSearchParams({
            response_type: 'code', client_id: cliente.client_id, redirect_uri: REDIRECT,
            code_challenge: desafio, code_challenge_method: 'S256', state, scope: 'estagio:leitura',
        });
        if (resource) consulta.set('resource', resource);
        const resposta = await fetch(`${amb.url}/authorize?${consulta}`, { redirect: 'manual' });
        return { status: resposta.status, local: resposta.headers.get('location') };
    }

    const camposDe = (local) => Object.fromEntries(new URL(local, 'http://x').searchParams);

    // Depois do "Permitir" ou "Negar", a tela leva de volta ao assistente por uma
    // página (meta refresh e botão), não por 302: devolve o destino dela.
    async function destinoDe(resposta) {
        const html = await resposta.text();
        const [, destino] = html.match(/data-destino="([^"]+)"/) || [];
        if (!destino) throw new Error(`sem destino de volta ao assistente (status ${resposta.status})`);
        return new URL(destino.replace(/&amp;/g, '&').replace(/&#34;/g, '"').replace(/&#39;/g, "'"));
    }

    // Fluxo completo até os tokens, autorizando como a pessoa informada.
    async function conectar(como, cliente) {
        const assistente = cliente || await registrar();
        const { verificador, desafio } = pkce();
        const { local } = await pedirAutorizacao(assistente, { desafio });
        const resposta = await amb.pedir('/oauth/consentimento', { como, corpo: { ...camposDe(local), decisao: 'permitir' } });
        const destino = await destinoDe(resposta);
        const { status, dados } = await json('/token', {
            form: { grant_type: 'authorization_code', code: destino.searchParams.get('code'), code_verifier: verificador,
                client_id: assistente.client_id, redirect_uri: REDIRECT, resource: RECURSO },
        });
        if (status !== 200) throw new Error(`token falhou: ${status} ${JSON.stringify(dados)}`);
        return { cliente: assistente, tokens: dados };
    }

    let proximoId = 1;
    async function rpc(token, method, params = {}) {
        return json('/mcp', {
            token,
            headers: { accept: 'application/json, text/event-stream' },
            corpo: { jsonrpc: '2.0', id: proximoId++, method, params },
        });
    }

    async function ferramenta(token, nome) {
        const { status, dados } = await rpc(token, 'tools/call', { name: nome, arguments: {} });
        if (status !== 200) throw new Error(`tools/call falhou: ${status} ${JSON.stringify(dados)}`);
        return JSON.parse(dados.result.content[0].text);
    }

    return { json, registrar, pedirAutorizacao, camposDe, destinoDe, conectar, rpc, ferramenta, pkce };
}

module.exports = { criarAssistente, RECURSO, REDIRECT, pkce };
