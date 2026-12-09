-- Registro das consultas feitas por assistentes de IA em nome da equipe
-- (orientador, supervisor do IFC, setor de estágios, administrador). Diz quem
-- consultou, por qual ferramenta, qual estudante (quando é um só) e quando.
-- Aparece na Administração; continua guardado mesmo depois de a conexão ser
-- revogada. As consultas do estudante ao próprio estágio não entram aqui.
CREATE TABLE IF NOT EXISTS mcp_consultas (
    id BIGSERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    conexao_id BIGINT REFERENCES mcp_conexoes(id) ON DELETE SET NULL,
    ferramenta VARCHAR(40) NOT NULL,
    aluno_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    quantidade INTEGER,
    criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mcp_consultas_criada ON mcp_consultas(criada_em DESC);
CREATE INDEX IF NOT EXISTS idx_mcp_consultas_aluno ON mcp_consultas(aluno_id);
