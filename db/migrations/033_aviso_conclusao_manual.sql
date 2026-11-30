-- Último envio manual do aviso de conclusão das horas (botão do Acompanhamento):
-- no máximo uma vez por dia para cada estudante.
--
-- Esta coluna chegou a ser acrescentada na 032 depois que ela já tinha sido
-- aplicada em produção, e por isso não foi criada lá. Migrações aplicadas não
-- rodam de novo: alterações de esquema vão sempre num arquivo novo.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS aviso_conclusao_manual_em TIMESTAMPTZ;
