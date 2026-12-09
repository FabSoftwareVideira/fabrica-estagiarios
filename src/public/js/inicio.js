// Tela inicial: a linha do caminho do estágio avança e acende cada etapa conforme a
// página rola. Sem este script, ou com animações desativadas, tudo já aparece completo.
(() => {
    const etapas = [...document.querySelectorAll('.public-flow-step')];
    if (!etapas.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const avancos = etapas.map(() => -1); // só avança: rolar de volta não apaga
    const numeros = etapas.map((etapa) => etapa.querySelector('.public-flow-number'));
    let agendado = false;

    function atualizar() {
        agendado = false;
        const fimDaPagina = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
        const marca = innerHeight * 0.65;
        const centros = numeros.map((numero) => {
            const { top, height } = numero.getBoundingClientRect();
            return top + height / 2;
        });
        etapas.forEach((etapa, i) => {
            const trecho = i < etapas.length - 1 ? centros[i + 1] - centros[i] : 1;
            avancos[i] = Math.max(avancos[i], fimDaPagina ? 1 : Math.min(1, (marca - centros[i]) / trecho));
            etapa.classList.toggle('apagada', avancos[i] < 0);
            etapa.style.setProperty('--trecho', Math.max(0, avancos[i]));
        });
    }

    function agendar() {
        if (agendado) return;
        agendado = true;
        requestAnimationFrame(atualizar);
    }

    addEventListener('scroll', agendar, { passive: true });
    addEventListener('resize', agendar);
    atualizar();
})();
