// Confere as variáveis de ambiente antes de subir uma versão na produção ou na
// homologação (APP_ENV=production). Roda no serviço "migrar", que vem antes do
// web: com algum erro, o deploy para e a versão anterior continua no ar.
// O servidor também confere ao iniciar. Em desenvolvimento não confere nada.
//
// Erros impedem a subida. Avisos só aparecem no log.
// Valores dos arquivos de exemplo do repositório: são públicos.
const SEGREDOS_DE_EXEMPLO = ['dev-secret-troque-em-producao', 'sua-chave-secreta-aqui'];
const SENHAS_DE_EXEMPLO = ['changeme', 'senha123'];

const preenchida = (valor) => typeof valor === 'string' && valor.trim() !== '';

function lerUrl(valor) {
    try { return new URL(String(valor).trim()); } catch { return null; }
}

function conferirAmbiente(env = process.env) {
    const erros = [];
    const avisos = [];
    if (env.APP_ENV !== 'production') return { erros, avisos };
    const homologacao = env.HOMOLOGACAO === '1';
    const faltando = (nomes) => nomes.filter((nome) => !preenchida(env[nome]));

    // Sessão
    if (!preenchida(env.SESSION_SECRET)) erros.push('SESSION_SECRET não foi definida.');
    else if (SEGREDOS_DE_EXEMPLO.includes(env.SESSION_SECRET.trim())) erros.push('SESSION_SECRET está com o valor de exemplo do repositório. Gere outro: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    else if (env.SESSION_SECRET.trim().length < 16) erros.push('SESSION_SECRET é curta demais (mínimo de 16 caracteres).');

    // Banco
    for (const nome of faltando(['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB'])) erros.push(`${nome} não foi definida.`);
    if (SENHAS_DE_EXEMPLO.includes(String(env.POSTGRES_PASSWORD || '').trim())) avisos.push('POSTGRES_PASSWORD está com o valor de exemplo do repositório.');

    // Endereço público: links dos e-mails, login e assistentes de IA
    let appUrl = null;
    if (!preenchida(env.APP_URL)) {
        erros.push('APP_URL não foi definida (endereço público do sistema, ex.: https://estagios.exemplo.br). Sem ela, nenhum e-mail é enviado.');
    } else {
        appUrl = lerUrl(env.APP_URL);
        if (!appUrl || !['http:', 'https:'].includes(appUrl.protocol)) {
            erros.push(`APP_URL não é um endereço válido: "${env.APP_URL}". Use, por exemplo, https://estagios.exemplo.br.`);
            appUrl = null;
        } else if (appUrl.protocol !== 'https:') {
            erros.push('APP_URL precisa usar https.');
        } else if (appUrl.pathname !== '/' || appUrl.search || appUrl.hash) {
            erros.push('APP_URL deve ser só o endereço do site, sem caminho (ex.: https://estagios.exemplo.br).');
        } else if (String(env.APP_URL).trim().endsWith('/')) {
            avisos.push('APP_URL termina com barra; prefira sem (ex.: https://estagios.exemplo.br).');
        }
    }

    // Login com Google
    for (const nome of faltando(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL'])) {
        erros.push(`${nome} não foi definida: sem ela ninguém consegue entrar com a conta Google.`);
    }
    if (preenchida(env.GOOGLE_CALLBACK_URL)) {
        const retorno = lerUrl(env.GOOGLE_CALLBACK_URL);
        if (!retorno || retorno.protocol !== 'https:' || !retorno.pathname.endsWith('/auth/google/callback')) {
            erros.push(`GOOGLE_CALLBACK_URL deve ser https e terminar em /auth/google/callback (está "${env.GOOGLE_CALLBACK_URL}").`);
        } else if (appUrl && retorno.origin !== appUrl.origin) {
            erros.push(`GOOGLE_CALLBACK_URL (${retorno.origin}) não é do mesmo endereço de APP_URL (${appUrl.origin}).`);
        }
    }

    // E-mail: na homologação tudo vai para o Mailpit e SMTP_* é ignorado
    if (!homologacao) {
        for (const nome of faltando(['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'])) erros.push(`${nome} não foi definida: sem ela nenhum e-mail é enviado.`);
        if (preenchida(env.SMTP_PORT) && !/^\d+$/.test(env.SMTP_PORT.trim())) erros.push(`SMTP_PORT deve ser um número (está "${env.SMTP_PORT}").`);
    }

    // Opcionais com formato
    for (const nome of ['MCP_HABILITADO', 'MCP_EQUIPE_HABILITADO', 'MCP_ATIVIDADES_HABILITADO']) {
        if (preenchida(env[nome]) && !['true', 'false'].includes(env[nome].trim())) erros.push(`${nome} deve ser true ou false (está "${env[nome]}").`);
    }
    if (preenchida(env.BACKUP_HORA) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(env.BACKUP_HORA.trim())) avisos.push(`BACKUP_HORA deve estar no formato HH:MM (está "${env.BACKUP_HORA}"); vale 03:00.`);
    if (preenchida(env.BACKUP_RETENCAO_DIAS) && !/^[1-9]\d*$/.test(env.BACKUP_RETENCAO_DIAS.trim())) avisos.push(`BACKUP_RETENCAO_DIAS deve ser um número de dias (está "${env.BACKUP_RETENCAO_DIAS}").`);

    return { erros, avisos };
}

// Mostra o resultado no log. Devolve false quando há erro.
function conferirOuAvisar(origem, env = process.env, saida = console) {
    const { erros, avisos } = conferirAmbiente(env);
    const ambiente = env.HOMOLOGACAO === '1' ? 'homologação' : 'produção';
    avisos.forEach((aviso) => saida.warn(`[${origem}] aviso de configuração (${ambiente}): ${aviso}`));
    if (!erros.length) return true;
    saida.error(`[${origem}] a versão não vai subir: corrija as variáveis de ambiente da ${ambiente} (aba Environment do Dokploy).`);
    erros.forEach((erro) => saida.error(`[${origem}]   - ${erro}`));
    return false;
}

module.exports = { conferirAmbiente, conferirOuAvisar };
