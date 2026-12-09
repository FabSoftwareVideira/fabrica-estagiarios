// Rotas do servidor MCP para assistentes de IA (ChatGPT, Claude).
//
// rotasProtocolo: chamadas feitas pelos servidores dos assistentes, sem cookie
//   nem página de origem: metadados OAuth (/.well-known/*), registro dinâmico
//   (/register), /authorize, /token, /revoke e o próprio /mcp. Ficam antes da
//   sessão, dos leitores de corpo e da verificação de origem (src/app.js).
// rotasTelas: o que a pessoa vê no navegador, com a sessão do login Google:
//   a tela de consentimento e a lista de assistentes conectados.
const express = require('express');
const cors = require('cors');
const { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } = require('@modelcontextprotocol/sdk/server/auth/router.js');
const { requireBearerAuth } = require('@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js');
const { redirectUriMatches } = require('@modelcontextprotocol/sdk/server/auth/handlers/authorize.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const oauth = require('../models/mcpOauth');
const usuariosModel = require('../models/usuarios');
const { CSP } = require('../middleware/seguranca');
const { setFlash } = require('../middleware/auth');
const { criarProvedor, escoposConcedidos } = require('./provedorOauth');
const { criarServidorMcp } = require('./ferramentas');
const { ESCOPO_LEITURA, CAMINHO_MCP, CAMINHO_CONSENTIMENTO } = require('./config');

// ── Protocolo ────────────────────────────────────────────────────────────
function rotasProtocolo({ emissor, recurso }, { limites = true } = {}) {
    const router = express.Router();
    const provedor = criarProvedor({ recurso });
    const semLimite = limites ? {} : { rateLimit: false };

    router.use(mcpAuthRouter({
        provider: provedor,
        issuerUrl: emissor,
        resourceServerUrl: recurso,
        resourceName: 'Controle de Estágio · IFC Videira',
        scopesSupported: [ESCOPO_LEITURA],
        authorizationOptions: semLimite,
        tokenOptions: semLimite,
        clientRegistrationOptions: semLimite,
        revocationOptions: semLimite,
    }));

    const exigirToken = requireBearerAuth({
        verifier: provedor,
        requiredScopes: [ESCOPO_LEITURA],
        resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(recurso),
    });

    router.use(CAMINHO_MCP, cors({ exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'] }));
    router.post(CAMINHO_MCP, exigirToken, express.json({ limit: '256kb' }), async (req, res, next) => {
        try {
            // a conta pode ter sido desativada depois da autorização, como no attachUser
            const usuario = await usuariosModel.buscarAcessoPorId(req.auth.extra.usuarioId);
            if (!usuario || !usuario.ativo) {
                await oauth.revogarConexao(req.auth.extra.usuarioId, req.auth.extra.conexaoId);
                res.set('WWW-Authenticate', 'Bearer error="invalid_token", error_description="Conta desativada"');
                return res.status(401).json({ error: 'invalid_token', error_description: 'Conta desativada' });
            }
            if (usuario.tipo !== 'aluno') {
                return res.status(403).json({ error: 'insufficient_scope', error_description: 'Por enquanto só estudantes consultam o estágio pelo assistente.' });
            }

            // sem estado: um servidor e um transporte por requisição, respostas em JSON
            const servidor = criarServidorMcp(usuario.id);
            const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
            res.on('close', () => {
                transporte.close();
                servidor.close();
            });
            await servidor.connect(transporte);
            await transporte.handleRequest(req, res, req.body);
        } catch (erro) {
            next(erro);
        }
    });
    // sem sessão MCP: não há fluxo de eventos (GET) nem sessão para encerrar (DELETE)
    router.all(CAMINHO_MCP, (req, res) => {
        res.set('Allow', 'POST').status(405).json({
            jsonrpc: '2.0', error: { code: -32000, message: 'Método não permitido.' }, id: null,
        });
    });
    return router;
}

// ── Telas ────────────────────────────────────────────────────────────────
// Releitura do pedido de autorização que veio na URL (ou no formulário):
// o cliente e o redirect_uri são conferidos de novo no banco.
async function lerPedido(origem, recurso) {
    const texto = (campo) => (typeof origem[campo] === 'string' ? origem[campo] : '');
    const pedido = {
        clientId: texto('client_id'), redirectUri: texto('redirect_uri'), codeChallenge: texto('code_challenge'),
        state: texto('state'), escopos: escoposConcedidos(texto('scope').split(' ').filter(Boolean)),
    };
    if (!pedido.clientId || !pedido.redirectUri || !/^[A-Za-z0-9_-]{43,128}$/.test(pedido.codeChallenge)) return null;
    if (texto('resource') && texto('resource').replace(/\/+$/, '') !== recurso.href.replace(/\/+$/, '')) return null;
    const cliente = await oauth.buscarCliente(pedido.clientId);
    if (!cliente || !(cliente.redirect_uris || []).some((uri) => redirectUriMatches(pedido.redirectUri, uri))) return null;
    return { ...pedido, cliente };
}

function voltarAoAssistente(res, pedido, parametros) {
    const destino = new URL(pedido.redirectUri);
    for (const [chave, valor] of Object.entries(parametros)) destino.searchParams.set(chave, valor);
    if (pedido.state) destino.searchParams.set('state', pedido.state);
    res.redirect(302, destino.href);
}

// O formulário volta para o assistente por redirecionamento: a CSP precisa
// permitir esse destino em form-action, senão o navegador bloqueia.
function permitirDestinoDoFormulario(res, redirectUri) {
    const destino = new URL(redirectUri);
    const fonte = ['http:', 'https:'].includes(destino.protocol) ? destino.origin : destino.protocol;
    res.setHeader('Content-Security-Policy', CSP.replace("form-action 'self'", `form-action 'self' ${fonte}`));
}

const nomeDoAssistente = (cliente) => String(cliente.client_name || '').trim().slice(0, 80) || 'Assistente sem nome';

function rotasTelas({ recurso }, { entrarComGoogle }) {
    const router = express.Router();

    router.get(CAMINHO_CONSENTIMENTO, async (req, res) => {
        const pedido = await lerPedido(req.query, recurso);
        if (!pedido) return res.status(400).render('mcp_consentimento', { pedido: null, motivo: 'pedido_invalido' });
        // entra com o Google e volta para esta mesma tela, com o mesmo pedido
        if (!req.session.user) return entrarComGoogle(req, res, req.originalUrl);

        permitirDestinoDoFormulario(res, pedido.redirectUri);
        res.render('mcp_consentimento', {
            pedido,
            motivo: req.session.user.tipo === 'aluno' ? null : 'so_estudantes',
            nomeAssistente: nomeDoAssistente(pedido.cliente),
            destino: new URL(pedido.redirectUri).host || pedido.redirectUri,
            campos: {
                client_id: pedido.clientId, redirect_uri: pedido.redirectUri, code_challenge: pedido.codeChallenge,
                state: pedido.state, scope: pedido.escopos.join(' '), resource: recurso.href,
            },
        });
    });

    router.post(CAMINHO_CONSENTIMENTO, async (req, res) => {
        const pedido = await lerPedido(req.body, recurso);
        if (!pedido) return res.status(400).render('mcp_consentimento', { pedido: null, motivo: 'pedido_invalido' });
        const usuario = req.session.user;
        if (!usuario) return res.redirect('/login');
        if (req.body.decisao !== 'permitir' || usuario.tipo !== 'aluno') {
            return voltarAoAssistente(res, pedido, { error: 'access_denied', error_description: 'Autorização negada' });
        }
        const codigo = await oauth.autorizar({
            clientId: pedido.clientId, usuarioId: usuario.id, escopos: pedido.escopos, recurso: recurso.href,
            codeChallenge: pedido.codeChallenge, redirectUri: pedido.redirectUri,
        });
        voltarAoAssistente(res, pedido, { code: codigo });
    });

    router.get('/conta/assistentes', exigirEstudante, async (req, res) => {
        res.render('mcp_assistentes', {
            conexoes: await oauth.listarConexoes(req.session.user.id),
            enderecoMcp: recurso.href,
        });
    });

    router.post('/conta/assistentes/:id/revogar', exigirEstudante, async (req, res) => {
        const id = Number(req.params.id);
        const revogada = Number.isInteger(id) && await oauth.revogarConexao(req.session.user.id, id);
        setFlash(req, revogada ? 'success' : 'error', revogada
            ? 'Conexão removida. O assistente não consegue mais consultar o seu estágio.'
            : 'Conexão não encontrada.');
        res.redirect('/conta/assistentes');
    });

    return router;
}

function exigirEstudante(req, res, next) {
    if (!req.session.user) return res.redirect('/login');
    if (req.session.user.tipo !== 'aluno') return res.status(404).render('404');
    next();
}

module.exports = { rotasProtocolo, rotasTelas };
