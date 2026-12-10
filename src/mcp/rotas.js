// Rotas do servidor MCP para assistentes de IA (ChatGPT, Claude).
//
// rotasProtocolo: chamadas feitas pelos servidores dos assistentes, sem cookie
//   nem página de origem: metadados OAuth (/.well-known/*), registro dinâmico
//   (/register), /authorize, /token, /revoke e o próprio /mcp. Ficam antes da
//   sessão, dos leitores de corpo e da verificação de origem (src/app.js).
// rotasTelas: o que a pessoa vê no navegador, com a sessão do login Google:
//   a tela de consentimento e a lista de assistentes conectados.
//
// Quem conecta e com que escopo vem de escopoDoUsuario (src/mcp/config.js):
// estudante (o próprio estágio) e, com MCP_EQUIPE_HABILITADO, a equipe interna.
const express = require('express');
const cors = require('cors');
const { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } = require('@modelcontextprotocol/sdk/server/auth/router.js');
const { requireBearerAuth } = require('@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js');
const { redirectUriMatches } = require('@modelcontextprotocol/sdk/server/auth/handlers/authorize.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const oauth = require('../models/mcpOauth');
const usuariosModel = require('../models/usuarios');
const { setFlash, usuarioDoAcesso } = require('../middleware/auth');
const { criarProvedor } = require('./provedorOauth');
const { criarServidorMcp } = require('./ferramentas');
const { criarServidorEquipe } = require('./ferramentasEquipe');
const {
    ESCOPO_LEITURA, ESCOPO_EQUIPE, ESCOPO_ATIVIDADES, CAMINHO_MCP, CAMINHO_CONSENTIMENTO,
    escopoDoUsuario, escoposConcedidos, mcpAtividadesHabilitado,
} = require('./config');

// ── Protocolo ────────────────────────────────────────────────────────────
function rotasProtocolo({ emissor, recurso, escopos }, { limites = true } = {}) {
    const router = express.Router();
    const provedor = criarProvedor({ recurso });
    const semLimite = limites ? {} : { rateLimit: false };
    const metadadosDoRecurso = getOAuthProtectedResourceMetadataUrl(recurso);

    router.use(mcpAuthRouter({
        provider: provedor,
        issuerUrl: emissor,
        resourceServerUrl: recurso,
        resourceName: 'Controle de Estágio · IFC Videira',
        scopesSupported: escopos,
        authorizationOptions: semLimite,
        tokenOptions: semLimite,
        clientRegistrationOptions: semLimite,
        revocationOptions: semLimite,
    }));

    // o escopo exigido depende de quem é a pessoa: conferido logo abaixo
    const exigirToken = requireBearerAuth({ verifier: provedor, resourceMetadataUrl: metadadosDoRecurso });

    function recusar(res, status, erro, descricao) {
        res.set('WWW-Authenticate', `Bearer error="${erro}", error_description="${descricao}", resource_metadata="${metadadosDoRecurso}"`);
        return res.status(status).json({ error: erro, error_description: descricao });
    }

    router.use(CAMINHO_MCP, cors({ exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id'] }));
    router.post(CAMINHO_MCP, exigirToken, express.json({ limit: '256kb' }), async (req, res, next) => {
        try {
            const { usuarioId, conexaoId } = req.auth.extra;
            // a conta pode ter sido desativada depois da autorização, como no attachUser
            const acesso = await usuariosModel.buscarAcessoPorId(usuarioId);
            if (!acesso || !acesso.ativo) {
                await oauth.revogarConexao(usuarioId, conexaoId);
                return recusar(res, 401, 'invalid_token', 'Conta desativada');
            }
            // os papéis valem como estão agora, não como estavam na autorização
            const user = usuarioDoAcesso(acesso);
            const escopo = escopoDoUsuario(user);
            if (!escopo) return recusar(res, 403, 'insufficient_scope', 'Esta conta não pode consultar estágios pelo assistente.');
            if (!req.auth.scopes.includes(escopo)) return recusar(res, 403, 'insufficient_scope', 'Conecte o assistente de novo para atualizar a autorização.');

            // sem estado: um servidor e um transporte por requisição, respostas em JSON
            // registrar atividades: ligado no sistema e concedido nesta conexão (as antigas só leem)
            const atividades = !mcpAtividadesHabilitado() ? 'desligado'
                : req.auth.scopes.includes(ESCOPO_ATIVIDADES) ? 'liberado' : 'reconectar';
            const servidor = escopo === ESCOPO_LEITURA
                ? criarServidorMcp(user.id, { conexaoId, atividades })
                : criarServidorEquipe(user, { conexaoId });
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
        clientId: texto('client_id'), redirectUri: texto('redirect_uri'), codeChallenge: texto('code_challenge'), state: texto('state'),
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
    // Uma página que navega até o assistente, em vez de um 302 em resposta ao
    // formulário: o navegador aplica a CSP form-action a cada salto do 302, e o
    // retorno do Gemini repassa para outro domínio do Google, o que deixava a
    // tela parada depois do "Permitir".
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.render('mcp_voltar', { destino: destino.href, negado: Boolean(parametros.error) });
}

const nomeDoAssistente = (cliente) => String(cliente.client_name || '').trim().slice(0, 80) || 'Assistente sem nome';

// Por que a pessoa logada não pode autorizar (null quando pode).
function motivoDaRecusa(user) {
    if (escopoDoUsuario(user)) return null;
    return user.tipo === 'professor' && user.cargo === 'supervisor' ? 'externo' : 'so_estudantes';
}

function rotasTelas({ recurso }, { entrarComGoogle }) {
    const router = express.Router();

    router.get(CAMINHO_CONSENTIMENTO, async (req, res) => {
        const pedido = await lerPedido(req.query, recurso);
        if (!pedido) return res.status(400).render('mcp_consentimento', { pedido: null, motivo: 'pedido_invalido' });
        // entra com o Google e volta para esta mesma tela, com o mesmo pedido
        if (!req.session.user) return entrarComGoogle(req, res, req.originalUrl);

        res.render('mcp_consentimento', {
            pedido,
            motivo: motivoDaRecusa(req.session.user),
            equipe: escopoDoUsuario(req.session.user) === ESCOPO_EQUIPE,
            registraAtividades: escoposConcedidos(req.session.user).includes(ESCOPO_ATIVIDADES),
            nomeAssistente: nomeDoAssistente(pedido.cliente),
            destino: new URL(pedido.redirectUri).host || pedido.redirectUri,
            campos: {
                client_id: pedido.clientId, redirect_uri: pedido.redirectUri, code_challenge: pedido.codeChallenge,
                state: pedido.state, resource: recurso.href,
            },
        });
    });

    router.post(CAMINHO_CONSENTIMENTO, async (req, res) => {
        const pedido = await lerPedido(req.body, recurso);
        if (!pedido) return res.status(400).render('mcp_consentimento', { pedido: null, motivo: 'pedido_invalido' });
        const usuario = req.session.user;
        if (!usuario) return res.redirect('/login');
        const escopos = escoposConcedidos(usuario);
        if (req.body.decisao !== 'permitir' || !escopos.length) {
            return voltarAoAssistente(res, pedido, { error: 'access_denied', error_description: 'Autorização negada' });
        }
        const codigo = await oauth.autorizar({
            clientId: pedido.clientId, usuarioId: usuario.id, escopos, recurso: recurso.href,
            codeChallenge: pedido.codeChallenge, redirectUri: pedido.redirectUri,
        });
        voltarAoAssistente(res, pedido, { code: codigo });
    });

    router.get('/conta/assistentes', exigirQuemConecta, async (req, res) => {
        res.render('mcp_assistentes', {
            conexoes: await oauth.listarConexoes(req.session.user.id),
            // depois de desconectar: lembra de remover o conector no próprio assistente
            desconectado: req.query.desconectado === '1',
            equipe: escopoDoUsuario(req.session.user) === ESCOPO_EQUIPE,
        });
    });

    router.post('/conta/assistentes/:id/revogar', exigirQuemConecta, async (req, res) => {
        const id = Number(req.params.id);
        const revogada = Number.isInteger(id) && await oauth.revogarConexao(req.session.user.id, id);
        if (!revogada) {
            setFlash(req, 'error', 'Conexão não encontrada.');
            return res.redirect('/conta/assistentes');
        }
        res.redirect('/conta/assistentes?desconectado=1');
    });

    return router;
}

function exigirQuemConecta(req, res, next) {
    if (!req.session.user) return res.redirect('/login');
    if (!escopoDoUsuario(req.session.user)) return res.status(404).render('404');
    next();
}

module.exports = { rotasProtocolo, rotasTelas };
