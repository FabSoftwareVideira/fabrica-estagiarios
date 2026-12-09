-- Conexão com assistentes de IA (ChatGPT, Claude) pelo servidor MCP em /mcp.
-- O próprio sistema é o servidor OAuth 2.1: o assistente se registra sozinho
-- (registro dinâmico), a pessoa entra com o Google e autoriza, e o assistente
-- recebe um token só de leitura. Códigos e tokens ficam guardados apenas como
-- hash SHA-256: quem lê o banco não consegue usá-los.

-- Assistentes registrados (RFC 7591). O segredo, quando há, fica em texto porque
-- o SDK o compara assim; sozinho ele não dá acesso a nada sem um token da pessoa.
CREATE TABLE IF NOT EXISTS mcp_clientes (
    client_id VARCHAR(64) PRIMARY KEY,
    client_secret VARCHAR(128),
    client_secret_expires_at BIGINT,
    client_id_issued_at BIGINT NOT NULL,
    metadados JSONB NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Cada autorização dada por uma pessoa a um assistente. Revogar a conexão
-- invalida na hora todos os tokens dela.
CREATE TABLE IF NOT EXISTS mcp_conexoes (
    id BIGSERIAL PRIMARY KEY,
    client_id VARCHAR(64) NOT NULL REFERENCES mcp_clientes(client_id) ON DELETE CASCADE,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    escopos VARCHAR(200) NOT NULL,
    recurso VARCHAR(300),
    criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ultimo_uso_em TIMESTAMPTZ,
    revogada_em TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mcp_conexoes_usuario ON mcp_conexoes(usuario_id) WHERE revogada_em IS NULL;

-- Código de autorização: uso único e válido por poucos minutos.
CREATE TABLE IF NOT EXISTS mcp_codigos (
    codigo_hash CHAR(64) PRIMARY KEY,
    conexao_id BIGINT NOT NULL REFERENCES mcp_conexoes(id) ON DELETE CASCADE,
    code_challenge VARCHAR(128) NOT NULL,
    redirect_uri TEXT NOT NULL,
    expira_em TIMESTAMPTZ NOT NULL,
    usado_em TIMESTAMPTZ
);

-- Tokens de acesso (curtos) e de renovação (trocados a cada uso).
CREATE TABLE IF NOT EXISTS mcp_tokens (
    token_hash CHAR(64) PRIMARY KEY,
    conexao_id BIGINT NOT NULL REFERENCES mcp_conexoes(id) ON DELETE CASCADE,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('acesso', 'renovacao')),
    expira_em TIMESTAMPTZ NOT NULL,
    usado_em TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_conexao ON mcp_tokens(conexao_id);
