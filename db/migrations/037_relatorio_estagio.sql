-- Relatório descritivo de estágio: preenchido pelo estudante depois de cumprir
-- as horas e avaliado pelo orientador. Um relatório por estudante, do estágio
-- atual (versao_estagio); o PDF enviado fica no banco, para entrar nos backups.
--
--   formato   'pdf'      arquivo enviado pelo estudante (modelo do curso)
--             'escrito'  preenchido no sistema (Informática), PDF gerado na hora
--   situacao  'rascunho' → 'enviado' → 'aprovado' | 'devolvido' (volta a editar e reenviar)
CREATE TABLE IF NOT EXISTS relatorios (
    aluno_id          INTEGER PRIMARY KEY REFERENCES alunos(usuario_id) ON DELETE CASCADE,
    versao_estagio    INTEGER NOT NULL DEFAULT 0,
    formato           VARCHAR(10) NOT NULL CHECK (formato IN ('pdf', 'escrito')),
    situacao          VARCHAR(12) NOT NULL DEFAULT 'rascunho'
                          CHECK (situacao IN ('rascunho', 'enviado', 'aprovado', 'devolvido')),
    dados             JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(dados) = 'object'),
    arquivo           BYTEA,
    arquivo_nome      VARCHAR(200),
    arquivo_tamanho   INTEGER,
    parecer           TEXT NOT NULL DEFAULT '',
    historico         JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(historico) = 'array'),
    enviado_em        TIMESTAMPTZ,
    avaliado_em       TIMESTAMPTZ,
    avaliado_por      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (formato <> 'pdf' OR situacao = 'rascunho' OR arquivo IS NOT NULL)
);

-- E-mails do relatório (envio ao orientador e retorno ao estudante), ligáveis na
-- tela "E-mails automáticos" como os demais.
INSERT INTO configuracoes_emails (chave) VALUES ('relatorio') ON CONFLICT (chave) DO NOTHING;
