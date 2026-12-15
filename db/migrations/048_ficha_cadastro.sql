ALTER TABLE alunos ADD COLUMN IF NOT EXISTS ficha_cadastro JSONB;

ALTER TABLE alunos DROP CONSTRAINT IF EXISTS alunos_ano_curso_valido;
ALTER TABLE alunos ADD CONSTRAINT alunos_ano_curso_valido
    CHECK (ano_curso IS NULL OR ano_curso IN ('1', '2', '3', '4', '5', 'integralizado'));

-- Formulários anteriores continuam sujeitos à regra anterior no servidor.
ALTER TABLE alunos DROP CONSTRAINT IF EXISTS alunos_obrigatorio_nao_remunerado;
ALTER TABLE alunos ADD CONSTRAINT alunos_obrigatorio_nao_remunerado
    CHECK (ficha_cadastro IS NOT NULL OR NOT (COALESCE(estagio_obrigatorio, false) AND COALESCE(remunerado, false)));
