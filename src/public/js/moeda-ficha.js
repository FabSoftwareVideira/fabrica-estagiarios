(() => {
    const reais = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
    const milhares = /^\d{1,3}(?:\.\d{3})+$/;

    function centavos(valor) {
        const limpo = String(valor ?? '').trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
        let inteiro, fracao = '';
        if (limpo.includes(',')) {
            const partes = limpo.split(',');
            if (partes.length !== 2 || !/^\d{0,2}$/.test(partes[1])) return null;
            [inteiro, fracao] = partes;
            if (!/^\d+$/.test(inteiro) && !milhares.test(inteiro)) return null;
            inteiro = inteiro.replace(/\./g, '');
        } else if (milhares.test(limpo)) {
            inteiro = limpo.replace(/\./g, '');
        } else {
            if (!/^\d+(?:\.\d{0,2})?$/.test(limpo)) return null;
            [inteiro, fracao = ''] = limpo.split('.');
        }
        const total = Number(inteiro + fracao.padEnd(2, '0'));
        return Number.isSafeInteger(total) ? total : null;
    }

    function formatarCentavos(total) {
        return 'R$ ' + reais.format(Math.floor(total / 100)) + ',' + String(total % 100).padStart(2, '0');
    }

    function aplicarMascara(campo) {
        const mensagem = 'Informe um valor em reais, como R$ 1.234,56.';
        function atualizar(cursor) {
            const original = campo.value;
            const total = centavos(original);
            campo.setCustomValidity(original.trim() && total === null ? mensagem : '');
            if (total === null) return;
            const antes = original.slice(0, campo.selectionStart ?? original.length);
            const virgulaOriginal = original.indexOf(',');
            const pontoDecimal = /^\d+\.\d{0,2}$/.test(original.trim()) ? original.indexOf('.') : -1;
            const separador = virgulaOriginal >= 0 ? virgulaOriginal : pontoDecimal;
            campo.value = formatarCentavos(total);
            if (!cursor) return;
            const virgula = campo.value.indexOf(',');
            let posicao = virgula;
            if (separador >= 0 && antes.length > separador) {
                posicao += 1 + Math.min(2, antes.slice(separador + 1).replace(/\D/g, '').length);
            } else {
                const quantidade = antes.replace(/\D/g, '').length;
                let vistos = 0;
                for (let i = 3; i < virgula; i++) {
                    if (/\d/.test(campo.value[i]) && ++vistos === quantidade) {
                        posicao = i + 1;
                        break;
                    }
                }
            }
            campo.setSelectionRange(posicao, posicao);
        }

        campo.addEventListener('beforeinput', evento => {
            if (evento.inputType !== 'insertText' || campo.selectionStart !== campo.selectionEnd) return;
            const virgula = campo.value.indexOf(',');
            const posicao = campo.selectionStart;
            if (virgula < 0) return;
            if (evento.data === ',' || evento.data === '.') {
                evento.preventDefault();
                campo.setSelectionRange(virgula + 1, virgula + 1);
            } else if (/^\d$/.test(evento.data || '') && posicao > virgula && posicao < campo.value.length) {
                campo.setSelectionRange(posicao, posicao + 1);
            }
        });
        campo.addEventListener('input', () => atualizar(true));
        campo.addEventListener('blur', () => atualizar(false));
        atualizar(false);
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { centavos, formatarCentavos, aplicarMascara };
    } else {
        document.querySelectorAll('[data-moeda-ficha]').forEach(aplicarMascara);
    }
})();
