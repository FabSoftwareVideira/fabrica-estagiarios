// Liga o servidor MCP (assistentes de IA) e diz em que endereço ele responde.
// MCP_HABILITADO=true liga para estudantes; MCP_EQUIPE_HABILITADO=true libera
// também orientador, supervisor do IFC, setor de estágios e administrador.
// APP_URL é o endereço público do sistema: vira o emissor do OAuth e a base do
// recurso protegido (APP_URL + /mcp).
const ESCOPO_LEITURA = 'estagio:leitura'; // estudante: o próprio estágio
const ESCOPO_EQUIPE = 'estagios:equipe'; // equipe: os estudantes que a pessoa acompanha
const CAMINHO_MCP = '/mcp';
const CAMINHO_CONSENTIMENTO = '/oauth/consentimento';

function mcpHabilitado() {
    return process.env.MCP_HABILITADO === 'true';
}

function mcpEquipeHabilitado() {
    return mcpHabilitado() && process.env.MCP_EQUIPE_HABILITADO === 'true';
}

// Quem pode conectar um assistente e com qual escopo. O supervisor externo
// (cargo 'supervisor', de fora do IFC) não conecta.
function escopoDoUsuario(user) {
    if (!user) return null;
    if (user.tipo === 'aluno') return ESCOPO_LEITURA;
    if (user.tipo === 'professor' && user.cargo !== 'supervisor' && mcpEquipeHabilitado()) return ESCOPO_EQUIPE;
    return null;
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
        escopos: mcpEquipeHabilitado() ? [ESCOPO_LEITURA, ESCOPO_EQUIPE] : [ESCOPO_LEITURA],
    };
}

module.exports = {
    ESCOPO_LEITURA, ESCOPO_EQUIPE, CAMINHO_MCP, CAMINHO_CONSENTIMENTO,
    mcpHabilitado, mcpEquipeHabilitado, escopoDoUsuario, configuracaoMcp,
};
