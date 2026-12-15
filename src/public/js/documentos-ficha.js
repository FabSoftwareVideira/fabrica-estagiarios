(() => {
    const digitos = valor => String(valor || '').replace(/\D/g, '');

    function formatarCpf(valor) {
        const d = digitos(valor).slice(0, 11);
        const partes = [[0, 3, ''], [3, 6, '.'], [6, 9, '.'], [9, 11, '-']];
        return partes.filter(([a]) => d.length > a).map(([a, b, sep]) => sep + d.slice(a, b)).join('');
    }

    function formatarTelefone(valor) {
        const d = digitos(valor).slice(0, 11);
        if (!d) return '';
        let texto = '(' + d.slice(0, 2);
        if (d.length >= 2) texto += ')';
        if (d.length > 2) texto += ' ' + d[2];
        if (d.length > 3) texto += ' ' + d.slice(3, 7);
        if (d.length > 7) texto += '-' + d.slice(7);
        return texto;
    }

    function formatarRg(valor) {
        const d = String(valor || '').toUpperCase().replace(/[^0-9X]/g, '').slice(0, 11);
        if (/^\d{11}$/.test(d)) return formatarCpf(d);
        if (d.length < 2) return d;
        return d.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + d.at(-1);
    }

    function cpfValido(valor) {
        const d = digitos(valor);
        if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
        const digito = (n) => {
            const soma = Array.from(d.slice(0, n)).reduce((total, algarismo, i) => total + Number(algarismo) * (n + 1 - i), 0);
            return ((soma * 10) % 11) % 10;
        };
        return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
    }

    const telefoneValido = valor => /^\(\d{2}\) 9 \d{4}-\d{4}$/.test(valor);

    if (typeof module === 'object' && module.exports) {
        module.exports = { digitos, formatarTelefone, formatarRg, formatarCpf, cpfValido, telefoneValido };
        return;
    }

    const grupo = document.querySelector('[data-dados-pessoais-ficha]');
    if (!grupo) return;
    const telefone = grupo.querySelector('[name="ficha_telefone"]');
    const rg = grupo.querySelector('[name="ficha_rg"]');
    const cpf = grupo.querySelector('[name="ficha_cpf"]');
    let cpfDoRg = false;

    function validarCpf() {
        cpf.setCustomValidity(cpf.value && !cpfValido(cpf.value) ? 'Confira os dígitos verificadores do CPF.' : '');
    }

    telefone.addEventListener('input', () => {
        telefone.value = formatarTelefone(telefone.value);
        telefone.setCustomValidity(telefone.value && !telefoneValido(telefone.value)
            ? 'Informe o celular com DDD e 11 dígitos, no formato (49) 9 1234-5678.' : '');
    });
    rg.addEventListener('input', () => {
        rg.value = formatarRg(rg.value);
        const rgNumerico = /^\d{11}$/.test(rg.value.replace(/[.\-]/g, ''));
        if (rgNumerico && (!cpf.value || cpfDoRg)) {
            cpf.value = formatarCpf(rg.value);
            cpfDoRg = true;
        } else if (!rgNumerico && cpfDoRg) {
            cpf.value = '';
            cpfDoRg = false;
        }
        validarCpf();
    });
    cpf.addEventListener('input', () => {
        cpfDoRg = false;
        cpf.value = formatarCpf(cpf.value);
        validarCpf();
    });
})();
