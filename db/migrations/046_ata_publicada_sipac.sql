-- Ata da banca no SIPAC em dois passos.
-- 1) O orientador publica a ata no SIPAC, vincula os membros da banca como
--    assinantes e informa aqui o número do documento (ata_publicada_*).
-- 2) O setor de estágios confere e registra o recebimento (ata_sipac_*, 038),
--    o que conclui o processo do estágio.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_publicada_em TIMESTAMPTZ;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_publicada_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ata_publicada_referencia VARCHAR(100);

-- Instruções do SIPAC mostradas ao orientador (tipo de documento, unidade da
-- movimentação inicial e orientações), editadas pelo setor de estágios. Uma linha só.
CREATE TABLE IF NOT EXISTS configuracao_sipac (
    id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    tipo_documento  VARCHAR(120) NOT NULL DEFAULT 'ATA',
    unidade_destino VARCHAR(160) NOT NULL DEFAULT '11.01.07.01.03.03 VIDEIRA - COORD.EXTENSÃO, ESTAG EGRESSOS (11.01.07.01.03.03)',
    orientacoes     TEXT NOT NULL DEFAULT '',
    atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_por  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);
INSERT INTO configuracao_sipac (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
