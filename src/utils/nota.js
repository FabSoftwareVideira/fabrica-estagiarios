// Notas das fichas (FAA, FAPO e FAC): de 0 a 10, com vírgula ou ponto e um
// limite de casas decimais (FAA e FAPO: 1; FAC: 2).

// Devolve o número, ou null quando a nota não vale.
function lerNota(valor, casas = 1) {
    const bruto = typeof valor === 'number' ? String(valor) : (typeof valor === 'string' ? valor.trim().replace(',', '.') : '');
    const partes = bruto.match(/^(\d{1,2})(?:\.(\d+))?$/);
    if (!partes) return null;
    if (partes[2] && partes[2].replace(/0+$/, '').length > casas) return null;
    const numero = Number(bruto);
    return numero >= 0 && numero <= 10 ? numero : null;
}

// Para mostrar no campo: com vírgula, como o usuário digita.
function notaNoCampo(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor).trim().replace('.', ',');
}

// Atributos do campo de nota: texto com teclado numérico (o campo "number" do
// navegador não aceita vírgula em todos os idiomas e deixa passar valores fora
// da faixa ao salvar rascunho). A conferência fica em fichas.js e no servidor.
function atributosNota(casas = 1) {
    const decimais = `[.,][0-9]{1,${casas}}`;
    const exemplo = casas === 2 ? '8,75' : '8,5';
    return `inputmode="decimal" autocomplete="off" maxlength="${3 + casas}" pattern="(10([.,]0{1,${casas}})?|[0-9](${decimais})?)" `
        + `data-nota data-nota-casas="${casas}" title="Nota de 0 a 10, com até ${casas === 1 ? 'uma casa decimal' : 'duas casas decimais'} (ex.: ${exemplo})"`;
}

module.exports = { lerNota, notaNoCampo, atributosNota };
