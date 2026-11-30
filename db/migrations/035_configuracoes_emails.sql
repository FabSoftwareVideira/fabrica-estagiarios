-- E-mails automáticos que o administrador e o setor de estágios podem ligar e
-- desligar pela tela "E-mails automáticos". Todos começam ligados, como hoje.
-- (O relatório semanal continua com a própria configuração, em
-- configuracoes_relatorio_semanal.habilitado.)
CREATE TABLE IF NOT EXISTS configuracoes_emails (
    chave           VARCHAR(40) PRIMARY KEY,
    ativo           BOOLEAN NOT NULL DEFAULT true,
    atualizado_em   TIMESTAMPTZ,
    atualizado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);

INSERT INTO configuracoes_emails (chave) VALUES
    ('conclusao_horas'), ('prazo_banca'), ('lembrete_atividades'), ('convite_banca')
ON CONFLICT (chave) DO NOTHING;
