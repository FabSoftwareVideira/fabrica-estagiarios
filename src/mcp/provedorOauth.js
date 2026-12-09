// Servidor OAuth 2.1 do MCP, no formato que o mcpAuthRouter do SDK espera.
// A identificação da pessoa não fica aqui: /authorize só leva à tela de
// consentimento (src/mcp/rotas.js), que exige o login Google do sistema.
const { InvalidGrantError, InvalidTokenError, InvalidTargetError } = require('@modelcontextprotocol/sdk/server/auth/errors.js');
const oauth = require('../models/mcpOauth');
const { ESCOPOS, ESCOPO_LEITURA, CAMINHO_CONSENTIMENTO } = require('./config');

// Escopos pedidos que o sistema conhece; sem nenhum, o de leitura.
function escoposConcedidos(pedidos) {
    const conhecidos = (pedidos || []).filter((e) => ESCOPOS.includes(e));
    return conhecidos.length ? [...new Set(conhecidos)] : [ESCOPO_LEITURA];
}

const mesmoRecurso = (a, b) => a.href.replace(/\/+$/, '') === b.href.replace(/\/+$/, '');

function criarProvedor({ recurso }) {
    return {
        clientsStore: {
            getClient: (clientId) => oauth.buscarCliente(clientId),
            registerClient: (cliente) => oauth.registrarCliente(cliente),
        },

        // Pedido já validado pelo SDK (cliente, redirect_uri, PKCE S256): segue para a
        // tela de consentimento com os parâmetros na URL, que sobrevivem ao login.
        async authorize(client, params, res) {
            if (params.resource && !mesmoRecurso(params.resource, recurso)) {
                throw new InvalidTargetError('Este servidor de autorização só emite tokens para ' + recurso.href);
            }
            const consulta = new URLSearchParams({
                client_id: client.client_id,
                redirect_uri: params.redirectUri,
                code_challenge: params.codeChallenge,
                scope: escoposConcedidos(params.scopes).join(' '),
                resource: recurso.href,
            });
            if (params.state) consulta.set('state', params.state);
            res.redirect(302, `${CAMINHO_CONSENTIMENTO}?${consulta}`);
        },

        async challengeForAuthorizationCode(client, codigo) {
            const registro = await oauth.buscarCodigo(client.client_id, codigo);
            if (!registro) throw new InvalidGrantError('Código de autorização inválido ou expirado');
            return registro.code_challenge;
        },

        async exchangeAuthorizationCode(client, codigo, _verificador, redirectUri, resource) {
            if (resource && !mesmoRecurso(resource, recurso)) throw new InvalidTargetError('Recurso desconhecido');
            const registro = await oauth.gastarCodigo(client.client_id, codigo);
            if (!registro) throw new InvalidGrantError('Código de autorização inválido ou expirado');
            if (redirectUri && redirectUri !== registro.redirect_uri) throw new InvalidGrantError('redirect_uri diferente da autorização');
            return oauth.emitirTokens(registro.conexao_id, registro.escopos);
        },

        async exchangeRefreshToken(client, renovacao, _escopos, resource) {
            if (resource && !mesmoRecurso(resource, recurso)) throw new InvalidTargetError('Recurso desconhecido');
            const tokens = await oauth.renovar(client.client_id, renovacao);
            if (!tokens) throw new InvalidGrantError('Token de renovação inválido, expirado ou revogado');
            return tokens;
        },

        async verifyAccessToken(token) {
            const acesso = await oauth.verificarAcesso(token);
            if (!acesso) throw new InvalidTokenError('Token inválido, expirado ou revogado');
            return {
                token,
                clientId: acesso.client_id,
                scopes: acesso.escopos.split(' '),
                expiresAt: Number(acesso.expira_em),
                resource: acesso.recurso ? new URL(acesso.recurso) : undefined,
                extra: { usuarioId: acesso.usuario_id, conexaoId: Number(acesso.conexao_id) },
            };
        },

        async revokeToken(client, { token }) {
            await oauth.revogarPorToken(client.client_id, token);
        },
    };
}

module.exports = { criarProvedor, escoposConcedidos };
