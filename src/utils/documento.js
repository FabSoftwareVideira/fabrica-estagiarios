// CPF e CNPJ: validação pelos dígitos verificadores e formatação para exibir.
// No banco ficam só os dígitos (11 para CPF, 14 para CNPJ).

const somenteDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

function cpfValido(valor) {
    const d = somenteDigitos(valor);
    if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
    const digito = (tamanho) => {
        let soma = 0;
        for (let i = 0; i < tamanho; i += 1) soma += Number(d[i]) * (tamanho + 1 - i);
        const resto = (soma * 10) % 11;
        return resto === 10 ? 0 : resto;
    };
    return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
}

function cnpjValido(valor) {
    const d = somenteDigitos(valor);
    if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
    const digito = (tamanho) => {
        const pesos = tamanho === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
        const soma = pesos.reduce((total, peso, i) => total + Number(d[i]) * peso, 0);
        const resto = soma % 11;
        return resto < 2 ? 0 : 11 - resto;
    };
    return digito(12) === Number(d[12]) && digito(13) === Number(d[13]);
}

// CPF (pessoa física) ou CNPJ (pessoa jurídica), conforme a quantidade de dígitos.
// Devolve { valido, digitos, tipo } com tipo 'cpf', 'cnpj' ou null.
function lerDocumento(valor) {
    const digitos = somenteDigitos(valor);
    if (digitos.length === 11) return { valido: cpfValido(digitos), digitos, tipo: 'cpf' };
    if (digitos.length === 14) return { valido: cnpjValido(digitos), digitos, tipo: 'cnpj' };
    return { valido: false, digitos, tipo: null };
}

function formatarDocumento(valor) {
    const d = somenteDigitos(valor);
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    return d;
}

module.exports = { somenteDigitos, cpfValido, cnpjValido, lerDocumento, formatarDocumento };
