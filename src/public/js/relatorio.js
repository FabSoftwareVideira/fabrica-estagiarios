// Relatório de estágio: envio do PDF e formulário escrito.
document.addEventListener('DOMContentLoaded', () => {
    // Relatório de estágio: envio do PDF (o arquivo vai como application/pdf)
    document.querySelectorAll('[data-relatorio-upload]').forEach((form) => {
        const situacao = form.querySelector('[data-relatorio-upload-situacao]');
        form.addEventListener('submit', async (evento) => {
            evento.preventDefault();
            const arquivo = form.querySelector('input[type="file"]').files[0];
            if (!arquivo) return;
            const botao = form.querySelector('button[type="submit"]');
            botao.disabled = true;
            situacao.textContent = 'Enviando o arquivo…';
            try {
                const resposta = await fetch(form.getAttribute('action'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) },
                    body: arquivo,
                });
                const corpo = await resposta.json().catch(() => ({}));
                if (resposta.ok && corpo.ok) { window.location.reload(); return; }
                situacao.textContent = corpo.mensagem || 'Não foi possível enviar o arquivo. Tente de novo.';
            } catch (e) {
                situacao.textContent = 'Não foi possível enviar o arquivo. Confira a conexão e tente de novo.';
            }
            botao.disabled = false;
        });
    });

    // Relatório de estágio escrito: contador de caracteres dos campos com limite
    const atualizarContador = (campo) => {
        const caixa = campo.closest('.form-field');
        const contador = caixa && caixa.querySelector('[data-contador]');
        const max = Number(campo.getAttribute('maxlength'));
        if (!contador || !max) return;
        contador.textContent = `${campo.value.length}/${max}`;
        contador.classList.toggle('relatorio-contador-perto', campo.value.length >= max * 0.9);
    };
    document.querySelectorAll('.relatorio-form').forEach((form) => {
        form.querySelectorAll('input[maxlength], textarea[maxlength]').forEach(atualizarContador);
        form.addEventListener('input', (evento) => {
            if (evento.target.matches('input[maxlength], textarea[maxlength]')) atualizarContador(evento.target);
        });
    });

    // Relatório de estágio escrito: adicionar e remover atividades
    document.querySelectorAll('[data-relatorio-atividades]').forEach((lista) => {
        const numerar = () => lista.querySelectorAll('[data-relatorio-atividade]').forEach((item, i) => {
            item.querySelector('[data-numero]').textContent = String(i + 1);
        });
        const secao = lista.closest('section');
        const adicionar = secao && secao.querySelector('[data-relatorio-adicionar]');
        // soma das horas das atividades, comparada com as horas validadas
        const soma = secao && secao.querySelector('[data-relatorio-soma]');
        const validadas = secao && secao.querySelector('[data-relatorio-validadas]');
        const somar = () => {
            if (!soma) return;
            const total = Array.from(lista.querySelectorAll('[data-relatorio-horas]'))
                .reduce((acc, campo) => acc + (Number(campo.value.trim().replace(',', '.')) || 0), 0);
            soma.textContent = String(Math.round(total * 100) / 100).replace('.', ',');
            const alvo = validadas ? Number(validadas.dataset.relatorioValidadas) : 0;
            soma.classList.toggle('relatorio-soma-diferente', Boolean(alvo) && Math.abs(total - alvo) > 0.01);
        };
        if (adicionar) {
            adicionar.addEventListener('click', () => {
                const itens = lista.querySelectorAll('[data-relatorio-atividade]');
                if (itens.length >= 30) return;
                const novo = itens[itens.length - 1].cloneNode(true);
                novo.querySelectorAll('input, textarea').forEach((campo) => { campo.value = ''; });
                novo.querySelectorAll('legend small').forEach((rotulo) => rotulo.remove());
                novo.querySelectorAll('input[maxlength], textarea[maxlength]').forEach(atualizarContador);
                lista.appendChild(novo);
                numerar();
                somar();
                novo.querySelector('input').focus();
            });
        }
        lista.addEventListener('click', (evento) => {
            const remover = evento.target.closest('[data-relatorio-remover]');
            if (!remover) return;
            const itens = lista.querySelectorAll('[data-relatorio-atividade]');
            const item = remover.closest('[data-relatorio-atividade]');
            if (itens.length === 1) item.querySelectorAll('input, textarea').forEach((campo) => { campo.value = ''; atualizarContador(campo); });
            else item.remove();
            numerar();
            somar();
        });
        lista.addEventListener('input', (evento) => { if (evento.target.matches('[data-relatorio-horas]')) somar(); });
        somar();
    });
});
