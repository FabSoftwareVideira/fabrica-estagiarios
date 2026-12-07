-- Quem entra com o Google e ainda não tem cadastro só vê o formulário do estágio.
-- A conta é criada quando ele envia o formulário; até lá, "Salvar rascunho"
-- guarda o que foi preenchido aqui, pelo e-mail confirmado no Google.
CREATE TABLE IF NOT EXISTS cadastros_rascunhos (
    email VARCHAR(150) PRIMARY KEY,
    dados JSONB NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- aviso ao orientador de que há um estágio para aprovar
INSERT INTO configuracoes_emails (chave) VALUES ('estagio_aprovar') ON CONFLICT (chave) DO NOTHING;
