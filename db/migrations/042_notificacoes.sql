-- Avisos do sino. O texto e o link são montados na hora (src/config/notificacoes.js):
-- aqui ficam só o tipo, o estudante e quem recebe, sem dado pessoal.
CREATE TABLE IF NOT EXISTS notificacoes (
    id BIGSERIAL PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    aluno_id INTEGER NOT NULL REFERENCES alunos(usuario_id) ON DELETE CASCADE,
    tipo VARCHAR(30) NOT NULL,
    detalhe VARCHAR(20),
    quantidade INTEGER NOT NULL DEFAULT 1,
    criada_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    lida_em TIMESTAMPTZ
);
-- Enquanto não é lido, um aviso igual soma na mesma linha ("3 atividades para validar").
CREATE UNIQUE INDEX IF NOT EXISTS idx_notificacoes_nao_lidas ON notificacoes(usuario_id, aluno_id, tipo) WHERE lida_em IS NULL;
CREATE INDEX IF NOT EXISTS idx_notificacoes_usuario ON notificacoes(usuario_id, criada_em DESC);
CREATE INDEX IF NOT EXISTS idx_notificacoes_aluno ON notificacoes(aluno_id);
