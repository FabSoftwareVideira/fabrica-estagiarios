-- Concedentes e dados complementares do estágio.
--
-- * concedentes: empresas ou pessoas que oferecem o estágio, cadastradas
--   previamente pelo setor de estágios. "documento" guarda só os dígitos:
--   11 para CPF (pessoa física) e 14 para CNPJ (pessoa jurídica).
-- * alunos: ano do curso, auxílio estudantil, concedente, atividades previstas,
--   tipo do estágio (obrigatório ou não) e remuneração. Ficam nulos nos
--   estágios definidos antes desta migração.
-- * professores.cpf: CPF do supervisor (só dígitos).
-- * desligamentos.concedente_id: para o cancelamento do desligamento devolver
--   também a concedente.
CREATE TABLE IF NOT EXISTS concedentes (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(200) NOT NULL,
    documento VARCHAR(14) NOT NULL UNIQUE CHECK (documento ~ '^([0-9]{11}|[0-9]{14})$'),
    ativo BOOLEAN NOT NULL DEFAULT true,
    criado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em TIMESTAMP NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ano_curso VARCHAR(15);
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS auxilio_estudantil BOOLEAN;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS concedente_id INTEGER REFERENCES concedentes(id);
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS atividades_previstas VARCHAR(500);
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS estagio_obrigatorio BOOLEAN;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS remunerado BOOLEAN;
CREATE INDEX IF NOT EXISTS idx_alunos_concedente ON alunos(concedente_id);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alunos_ano_curso_valido') THEN
        ALTER TABLE alunos ADD CONSTRAINT alunos_ano_curso_valido
            CHECK (ano_curso IS NULL OR ano_curso IN ('1', '2', '3', 'integralizado'));
    END IF;
    -- estágio obrigatório não é remunerado
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alunos_obrigatorio_nao_remunerado') THEN
        ALTER TABLE alunos ADD CONSTRAINT alunos_obrigatorio_nao_remunerado
            CHECK (NOT (COALESCE(estagio_obrigatorio, false) AND COALESCE(remunerado, false)));
    END IF;
END $$;

ALTER TABLE professores ADD COLUMN IF NOT EXISTS cpf VARCHAR(11);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'professores_cpf_valido') THEN
        ALTER TABLE professores ADD CONSTRAINT professores_cpf_valido CHECK (cpf IS NULL OR cpf ~ '^[0-9]{11}$');
    END IF;
END $$;

ALTER TABLE desligamentos ADD COLUMN IF NOT EXISTS concedente_id INTEGER REFERENCES concedentes(id);
