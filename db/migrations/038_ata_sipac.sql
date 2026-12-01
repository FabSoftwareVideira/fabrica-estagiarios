-- Envio da ata da banca pelo SIPAC.
-- Depois que o orientador conclui a ata no sistema (alunos.encerrado_em), ele a
-- envia ao setor de estágios pelo SIPAC, com a assinatura dos membros da banca.
-- Esse envio acontece fora do sistema; o setor de estágios só registra aqui que
-- recebeu a ata, e é isso que conclui o processo do estágio.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_sipac_em TIMESTAMPTZ;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_sipac_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
-- número do documento ou do processo no SIPAC (opcional)
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_sipac_referencia VARCHAR(100);

-- Estágios encerrados antes deste controle: a ata já seguiu pelo fluxo antigo,
-- então contam como enviados (sem registro de quem marcou).
UPDATE alunos SET ata_sipac_em = encerrado_em
WHERE encerrado_em IS NOT NULL AND ata_sipac_em IS NULL;
