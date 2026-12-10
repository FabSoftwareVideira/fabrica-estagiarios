// Liga o servidor MCP (assistentes de IA) e diz em que endereço ele responde.
// MCP_HABILITADO=true liga para estudantes; MCP_EQUIPE_HABILITADO=true libera
// também orientador, supervisor do IFC, setor de estágios e administrador;
// MCP_ATIVIDADES_HABILITADO=true deixa o estudante registrar atividades pelo assistente.
// APP_URL é o endereço público do sistema: vira o emissor do OAuth e a base do
// recurso protegido (APP_URL + /mcp).
const ESCOPO_LEITURA = 'estagio:leitura'; // estudante: o próprio estágio
const ESCOPO_EQUIPE = 'estagios:equipe'; // equipe: os estudantes que a pessoa acompanha
const ESCOPO_ATIVIDADES = 'estagio:atividades'; // estudante: registrar atividades (além da leitura)
const CAMINHO_MCP = '/mcp';
const CAMINHO_CONSENTIMENTO = '/oauth/consentimento';

function mcpHabilitado() {
    return process.env.MCP_HABILITADO === 'true';
}

function mcpEquipeHabilitado() {
    return mcpHabilitado() && process.env.MCP_EQUIPE_HABILITADO === 'true';
}

function mcpAtividadesHabilitado() {
    return mcpHabilitado() && process.env.MCP_ATIVIDADES_HABILITADO === 'true';
}

// Quem pode conectar um assistente e com qual escopo. O supervisor externo
// (cargo 'supervisor', de fora do IFC) não conecta.
function escopoDoUsuario(user) {
    if (!user) return null;
    if (user.tipo === 'aluno') return ESCOPO_LEITURA;
    if (user.tipo === 'professor' && user.cargo !== 'supervisor' && mcpEquipeHabilitado()) return ESCOPO_EQUIPE;
    return null;
}

// Tudo o que a autorização concede: o escopo do papel e, ao estudante, o de
// registrar atividades quando ligado.
function escoposConcedidos(user) {
    const escopo = escopoDoUsuario(user);
    if (!escopo) return [];
    return escopo === ESCOPO_LEITURA && mcpAtividadesHabilitado() ? [escopo, ESCOPO_ATIVIDADES] : [escopo];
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
        escopos: [ESCOPO_LEITURA, ...(mcpAtividadesHabilitado() ? [ESCOPO_ATIVIDADES] : []), ...(mcpEquipeHabilitado() ? [ESCOPO_EQUIPE] : [])],
    };
}

// O que a tela "Assistentes conectados" e o perfil oferecem para vincular.
// O claude.ai abre o "Adicionar conector personalizado" já preenchido por este
// link (https://claude.com/docs/connectors/custom/add-unlisted). Ele só alcança
// endereços públicos, sem porta: em localhost o botão não aparece.
// O ChatGPT não tem link de instalação: o botão abre a tela de conectores dele e
// a pessoa cola o endereço copiado.
const CONECTORES_CHATGPT = 'https://chatgpt.com/settings/connectors';
const CONECTORES_CLAUDE = 'https://claude.ai/customize/connectors';
// O Gemini aceita MCP remoto como "app personalizado" (web), também sem link que
// preencha: o botão abre o Gemini e a pessoa adiciona nas Configurações.
const GEMINI = 'https://gemini.google.com/apps';
const NOME_CONECTOR = 'Estágio IFC Videira';

function linksDeConexao(recurso) {
    const endereco = recurso.href;
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(recurso.hostname) || recurso.hostname.endsWith('.localhost');
    const claudeAlcanca = recurso.protocol === 'https:' && !recurso.port && !local;
    const claude = new URL('https://claude.ai/customize/connectors');
    claude.searchParams.set('modal', 'add-custom-connector');
    claude.searchParams.set('connectorName', NOME_CONECTOR);
    claude.searchParams.set('connectorUrl', endereco);
    return {
        nome: NOME_CONECTOR,
        endereco,
        claude: claudeAlcanca ? claude.href : null,
        chatgpt: CONECTORES_CHATGPT,
        // para remover o conector no assistente: o sistema só corta o acesso, não apaga
        // o conector da conta da pessoa no Claude ou no ChatGPT
        conectoresClaude: CONECTORES_CLAUDE,
        gemini: GEMINI,
        comandoClaudeCode: `claude mcp add --transport http estagio ${endereco}`,
        comandoGeminiCli: `gemini mcp add --transport http estagio ${endereco}`,
    };
}

module.exports = {
    ESCOPO_LEITURA, ESCOPO_EQUIPE, ESCOPO_ATIVIDADES, CAMINHO_MCP, CAMINHO_CONSENTIMENTO, NOME_CONECTOR,
    mcpHabilitado, mcpEquipeHabilitado, mcpAtividadesHabilitado, escopoDoUsuario, escoposConcedidos, configuracaoMcp, linksDeConexao,
};
