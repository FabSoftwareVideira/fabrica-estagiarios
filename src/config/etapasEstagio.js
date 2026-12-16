// Etapas do formulário de inclusão do estágio (views/professor_estagio_form.ejs),
// na ordem das abas. Um erro de validação reabre o formulário na etapa do campo.
const ETAPAS = ['Estagiário', 'Curso', 'Orientador', 'Concedente', 'Estágio', 'Horários', 'Revisão'];
const ETAPA = Object.freeze({ estagiario: 0, curso: 1, orientador: 2, concedente: 3, estagio: 4, horarios: 5 });

module.exports = { ETAPAS, ETAPA };
