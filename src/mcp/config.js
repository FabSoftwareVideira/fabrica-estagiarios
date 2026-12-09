// Liga o servidor MCP (assistentes de IA) e diz em que endereço ele responde.
// MCP_HABILITADO=true liga; APP_URL é o endereço público do sistema e vira o
// emissor do OAuth e a base do recurso protegido (APP_URL + /mcp).
const ESCOPO_LEITURA = 'estagio:leitura';
const ESCOPOS = [ESCOPO_LEITURA];
const CAMINHO_MCP = '/mcp';
const CAMINHO_CONSENTIMENTO = '/oauth/consentimento';

function mcpHabilitado() {
    return process.env.MCP_HABILITADO === 'true';
}

// null quando desligado; erro de configuração quando ligado sem APP_URL válido.
function configuracaoMcp() {
    if (!mcpHabilitado()) return null;
    let base;
    try {
        base = new URL(String(process.env.APP_URL || '').replace(/\/+$/, ''));
    } catch {
        throw new Error('MCP_HABILITADO=true exige APP_URL com o endereço público do sistema (ex.: https://estagios.exemplo.br).');
    }
    if (base.pathname !== '/' || base.search || base.hash) {
        throw new Error('APP_URL deve ser só o endereço do site, sem caminho (ex.: https://estagios.exemplo.br).');
    }
    return {
        emissor: base,
        recurso: new URL(CAMINHO_MCP, base),
    };
}

module.exports = { ESCOPO_LEITURA, ESCOPOS, CAMINHO_MCP, CAMINHO_CONSENTIMENTO, mcpHabilitado, configuracaoMcp };
