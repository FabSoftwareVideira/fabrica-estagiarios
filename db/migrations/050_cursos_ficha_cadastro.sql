-- Alinha os cursos aceitos no banco aos cursos disponíveis na ficha.
ALTER TABLE alunos DROP CONSTRAINT IF EXISTS alunos_curso_check;
ALTER TABLE alunos ADD CONSTRAINT alunos_curso_check CHECK (
    curso IN (
        'Curso Técnico de Agropecuária Integrado ao Ensino Médio',
        'Curso Técnico em Eletroeletrônica Integrado ao Ensino Médio',
        'Curso Técnico em Informática Integrado ao Ensino Médio',
        'Eletrotécnica - subsequente',
        'Segurança do Trabalho - subsequente',
        'Agronomia - superior',
        'Ciências da Computação - superior',
        'Engenharia Elétrica - superior',
        'Pedagogia - superior'
    )
);
