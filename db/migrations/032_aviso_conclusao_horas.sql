-- Aviso por e-mail quando o estagiário cumpre a carga horária: guarda a versão
-- do estágio já avisada, para que cada estágio gere um único aviso.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS aviso_conclusao_versao INTEGER;
-- Último envio manual (botão do Acompanhamento): no máximo uma vez por dia
-- para cada estudante.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS aviso_conclusao_manual_em TIMESTAMPTZ;

-- Estágios já concluídos antes deste recurso não recebem o aviso retroativo.
UPDATE alunos SET aviso_conclusao_versao = versao_estagio
WHERE status = 'concluido' AND aviso_conclusao_versao IS NULL;
