-- Solicitação de estágio feita pelo próprio estudante.
-- Usa a mesma tabela dos rascunhos da inclusão de estágios: o estudante preenche
-- a mesma tela que o setor de estágios, guarda como rascunho e envia. Enviada
-- (enviado_em), a solicitação aparece para o setor, que revisa e conclui a
-- inclusão. Rascunhos do setor continuam com aluno_id nulo.
ALTER TABLE estagios_rascunhos ADD COLUMN IF NOT EXISTS aluno_id INTEGER REFERENCES alunos(usuario_id) ON DELETE CASCADE;
ALTER TABLE estagios_rascunhos ADD COLUMN IF NOT EXISTS enviado_em TIMESTAMP;
-- uma solicitação por estudante
CREATE UNIQUE INDEX IF NOT EXISTS idx_estagios_rascunhos_aluno ON estagios_rascunhos(aluno_id) WHERE aluno_id IS NOT NULL;
