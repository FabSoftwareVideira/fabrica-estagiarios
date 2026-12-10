-- Atividades registradas pelo assistente de IA (MCP, ferramenta registrar_atividade).
-- origem: 'sistema' (tela) ou 'assistente'. O supervisor vê um selo na validação.
-- mcp_conexao_id: qual conexão registrou; some se a conexão for apagada.
-- Ao editar a atividade pela tela, ela volta a ser do sistema (ver models/atividades.js).
ALTER TABLE atividades ADD COLUMN IF NOT EXISTS origem VARCHAR(12) NOT NULL DEFAULT 'sistema';
ALTER TABLE atividades ADD COLUMN IF NOT EXISTS mcp_conexao_id BIGINT REFERENCES mcp_conexoes(id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'atividades_origem_check') THEN
        ALTER TABLE atividades ADD CONSTRAINT atividades_origem_check CHECK (origem IN ('sistema', 'assistente'));
    END IF;
END $$;
