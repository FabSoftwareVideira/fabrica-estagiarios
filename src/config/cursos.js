const CURSOS = Object.freeze([
    'Curso Técnico de Agropecuária Integrado ao Ensino Médio',
    'Curso Técnico em Eletroeletrônica Integrado ao Ensino Médio',
    'Curso Técnico em Informática Integrado ao Ensino Médio',
    'Eletrotécnica - subsequente',
    'Segurança do Trabalho - subsequente',
    'Agronomia - superior',
    'Ciências da Computação - superior',
    'Engenharia Elétrica - superior',
    'Pedagogia - superior',
]);

function ehCurso(valor) {
    return CURSOS.includes(valor);
}

const CARGAS_POR_CURSO = Object.freeze(Object.fromEntries(
    CURSOS.map((curso, i) => [curso, [120, 100, 60, 240, 100, 360, null, 240, 40][i]])
));

function limiteAnosCurso(curso) {
    const nome = String(curso || '').toLowerCase();
    if (nome.includes('integrado')) return 3;
    if (nome.includes('subsequente')) return 2;
    return 5;
}

// Os cursos técnicos integrados ao ensino médio são anuais; os demais, semestrais.
function cursoAnual(curso) {
    return String(curso || '').toLowerCase().includes('integrado');
}

const ANOS_POR_CURSO = Object.freeze(Object.fromEntries(CURSOS.map(curso => [curso, limiteAnosCurso(curso)])));

module.exports = { CURSOS, CARGAS_POR_CURSO, ANOS_POR_CURSO, limiteAnosCurso, cursoAnual, ehCurso };
