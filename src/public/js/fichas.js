// Fichas: médias da FAA e da FAC e cálculo da ata da banca.
function formatarNumero(valor, casas = 2) {
    if (valor === null || valor === undefined || Number.isNaN(valor)) return '—';
    return Number(valor).toFixed(casas).replace('.', ',');
}

function iniciarAta(form) {
    const SOMA_PESOS = 10;
    const ler = (valor) => {
        const n = parseFloat(String(valor).replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    };

    const calcular = () => {
        const pontos = {};

        form.querySelectorAll('[data-ata-nota]').forEach((campo) => {
            const nota = ler(campo.value);
            pontos[campo.dataset.ataNota] = nota === null ? null : (nota * Number(campo.dataset.peso)) / SOMA_PESOS;
        });
        form.querySelectorAll('[data-ata-fixa]').forEach((item) => {
            const nota = ler(item.dataset.valor);
            pontos[item.dataset.ataFixa] = nota === null ? null : (nota * Number(item.dataset.peso)) / SOMA_PESOS;
        });
        form.querySelectorAll('[data-ata-banca]').forEach((linha) => {
            const notas = Array.from(linha.querySelectorAll('[data-banca]')).map((c) => ler(c.value)).filter((n) => n !== null);
            const media = notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null;
            linha.querySelector('[data-media]').textContent = formatarNumero(media);
            pontos[linha.dataset.chave] = media === null ? null : (media * Number(linha.dataset.peso)) / SOMA_PESOS;
        });

        let final = 0;
        Object.entries(pontos).forEach(([chave, valor]) => {
            if (valor !== null) final += valor;
            document.querySelectorAll(`[data-pt="${chave}"]`).forEach((c) => { c.textContent = formatarNumero(valor); });
        });
        const textoFinal = formatarNumero(Math.round((final + Number.EPSILON) * 100) / 100);
        document.querySelectorAll('[data-ata-final]').forEach((c) => { c.textContent = textoFinal; });
    };

    form.addEventListener('input', calcular);

    const ressalva = form.querySelector('[data-ressalva]');
    form.querySelectorAll('input[name="resultado"]').forEach((radio) => {
        radio.addEventListener('change', () => {
            if (ressalva) ressalva.hidden = form.querySelector('input[name="resultado"]:checked').value !== 'aprovado_ressalva';
        });
    });

    // escolher uma data de ressalva marca a opção correspondente
    ['corrigir_relatorio', 'refazer_apresentacao'].forEach((nome) => {
        const caixa = form.querySelector(`input[name="${nome}"]`);
        const data = form.querySelector(`input[name="${nome}_ate"]`);
        if (caixa && data) {
            data.addEventListener('input', () => { if (data.value) caixa.checked = true; });
        }
    });

    calcular();
}

// Nota de 0 a 10, com vírgula ou ponto e até data-nota-casas decimais.
// Devolve null quando não vale (campo vazio também).
function lerNotaCampo(input) {
    const casas = Number(input.dataset.notaCasas) || 1;
    const bruto = input.value.trim().replace(',', '.');
    const partes = bruto.match(/^(\d{1,2})(?:\.(\d+))?$/);
    if (!partes || (partes[2] && partes[2].replace(/0+$/, '').length > casas)) return null;
    const numero = Number(bruto);
    return numero >= 0 && numero <= 10 ? numero : null;
}

// Mensagem clara no próprio campo (vale para FAA, FAPO e FAC)
function conferirNota(input) {
    const casas = Number(input.dataset.notaCasas) || 1;
    const valor = input.value.trim();
    let mensagem = '';
    if (valor && lerNotaCampo(input) === null) {
        const numero = Number(valor.replace(',', '.'));
        mensagem = Number.isFinite(numero) && (numero > 10 || numero < 0)
            ? 'A nota vai de 0 a 10.'
            : `Use até ${casas === 1 ? 'uma casa decimal' : 'duas casas decimais'}, com vírgula (ex.: ${casas === 1 ? '8,5' : '8,75'}).`;
    }
    input.setCustomValidity(mensagem);
    return !mensagem;
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-nota]').forEach((input) => {
        input.addEventListener('input', () => conferirNota(input));
        input.addEventListener('blur', () => { if (!conferirNota(input)) input.reportValidity(); });
    });

    // calcula a nota final da FAA enquanto o aluno preenche as notas
    const notasFaa = document.querySelectorAll('[data-faa-nota]');
    const mediaFaa = document.getElementById('faa-media');

    if (notasFaa.length > 0 && mediaFaa) {
        const atualizarMedia = () => {
            const soma = Array.from(notasFaa).reduce((total, input) => {
                const nota = lerNotaCampo(input);
                return total + (nota === null ? 0 : nota);
            }, 0);
            mediaFaa.textContent = (soma / notasFaa.length).toFixed(2).replace('.', ',');
        };

        notasFaa.forEach((input) => input.addEventListener('input', atualizarMedia));
        atualizarMedia();
    }

    // média da FAC enquanto o supervisor preenche (mesmo arredondamento do PDF)
    const notasFac = document.querySelectorAll('[data-fac-nota]');
    const mediaFac = document.getElementById('fac-media');
    if (notasFac.length > 0 && mediaFac) {
        const ajuda = document.getElementById('fac-media-ajuda');
        const tipo = document.getElementById('fac-media-tipo');
        // enquanto falta nota, a média é parcial (só das notas válidas já preenchidas)
        const atualizarMediaFac = () => {
            const validas = Array.from(notasFac).map((input) => input.value.trim().replace(',', '.'))
                .filter((n) => n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0 && Number(n) <= 10);
            const completas = validas.length === notasFac.length;
            mediaFac.textContent = validas.length
                ? (Math.round(validas.reduce((soma, n) => soma + Math.round(Number(n) * 10), 0) / validas.length) / 10).toFixed(1).replace('.', ',')
                : '—';
            if (tipo) tipo.textContent = completas ? 'final' : 'parcial';
            if (ajuda) ajuda.textContent = `${validas.length} de ${notasFac.length} notas preenchidas`;
        };
        notasFac.forEach((input) => input.addEventListener('input', atualizarMediaFac));
        atualizarMediaFac();
    }

    document.querySelectorAll('[data-ata]').forEach(iniciarAta);
});
