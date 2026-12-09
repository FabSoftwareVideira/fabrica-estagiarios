// Tour guiado pelo sistema, com a Driver.js (servida em /vendor/driver).
// Os passos e se o tour abre vêm do servidor (partials/tour.ejs, src/utils/tour.js).
// Começa no DOMContentLoaded, depois do navegacao.js, que é quem faz o ☰ abrir.
document.addEventListener('DOMContentLoaded', () => {
    const dados = document.getElementById('tour-dados');
    const biblioteca = window.driver && window.driver.js && window.driver.js.driver;
    if (!dados || !biblioteca) return;
    const tour = JSON.parse(dados.textContent);

    // No celular, os itens do menu ficam dentro do ☰: abre o menu durante o tour.
    const botaoMenu = document.querySelector('.nav-toggle');
    const menuFechado = botaoMenu && getComputedStyle(botaoMenu).display !== 'none' && botaoMenu.getAttribute('aria-expanded') !== 'true';
    if (menuFechado) botaoMenu.click();

    const visivel = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const passos = tour.passos
        .filter((p) => !p.elemento || visivel(document.querySelector(p.elemento)))
        .map((p) => ({ element: p.elemento || undefined, popover: { title: p.titulo, description: p.texto } }));

    // tira o ?tour=1 do endereço, para não reabrir ao atualizar a página
    const url = new URL(window.location.href);
    if (url.searchParams.has('tour')) {
        url.searchParams.delete('tour');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }

    const guia = biblioteca({
        steps: passos,
        showProgress: true,
        progressText: '{{current}} de {{total}}',
        nextBtnText: 'Próximo',
        prevBtnText: 'Voltar',
        doneBtnText: 'Concluir',
        popoverClass: 'tour-popover',
        smoothScroll: true,
        overlayOpacity: 0.55,
        onDestroyed: () => {
            if (menuFechado && botaoMenu.getAttribute('aria-expanded') === 'true') botaoMenu.click();
            // terminou ou fechou: não abre mais sozinho
            fetch('/conta/tour', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
        },
    });
    guia.drive();
});
