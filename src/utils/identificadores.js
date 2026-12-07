// Conferência de identificadores e e-mails vindos da URL ou de formulários.

// Inteiro positivo que cabe na coluna INTEGER do banco.
function idNaUrlValido(valor) {
    return /^[1-9]\d{0,9}$/.test(String(valor || '')) && Number(valor) <= 2147483647;
}

function emailValido(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 150;
}

module.exports = { idNaUrlValido, emailValido };
