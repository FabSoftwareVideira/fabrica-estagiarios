// Botões "Copiar" (data-copiar="texto"): copia e confirma no próprio botão.
function copiarComSelecao(texto) {
    // navegadores sem permissão para a área de transferência (ou fora de HTTPS)
    const campo = document.createElement('textarea');
    campo.value = texto;
    campo.setAttribute('readonly', '');
    campo.style.position = 'fixed';
    campo.style.opacity = '0';
    document.body.appendChild(campo);
    campo.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    campo.remove();
    return ok;
}

document.querySelectorAll('[data-copiar]').forEach((botao) => {
    const rotulo = botao.textContent;
    botao.addEventListener('click', async () => {
        const texto = botao.dataset.copiar;
        let ok = false;
        try {
            await navigator.clipboard.writeText(texto);
            ok = true;
        } catch {
            ok = copiarComSelecao(texto);
        }
        botao.textContent = ok ? 'Copiado!' : 'Não deu para copiar: selecione o endereço';
        setTimeout(() => { botao.textContent = rotulo; }, 2500);
    });
});
