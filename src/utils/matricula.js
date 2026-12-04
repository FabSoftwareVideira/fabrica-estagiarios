// Matrícula do estudante no IFC: obrigatória e só com números (ex.: 2025008076).
// Espaços digitados ou colados no meio são ignorados.
const MENSAGEM_MATRICULA = 'Informe a matrícula do estudante, só com números e até 20 dígitos (ex.: 2025008076).';

// { valida, valor }: valor é a matrícula limpa (null quando não foi informada).
function lerMatricula(entrada) {
    const valor = typeof entrada === 'string' ? entrada.replace(/\s+/g, '') : '';
    if (!valor) return { valida: false, valor: null };
    return { valida: /^\d{1,20}$/.test(valor), valor };
}

module.exports = { lerMatricula, MENSAGEM_MATRICULA };
