// Tela "Como funciona": setas entre os passos, painel de detalhes, filtro por
// pessoa e modo de apresentação (percorre os passos em ordem).
// Sem JavaScript, a tela mostra o diagrama e todos os detalhes em sequência.
(() => {
    const raiz = document.querySelector('.como-funciona');
    const diagrama = raiz && raiz.querySelector('[data-cf-diagrama]');
    if (!diagrama) return;
    raiz.classList.add('js-cf');

    const svg = diagrama.querySelector('[data-cf-setas]');
    const painel = raiz.querySelector('[data-cf-painel]');
    const desvios = raiz.querySelector('.cf-desvios');
    const passos = [...diagrama.querySelectorAll('[data-cf-passo]')];
    const porId = Object.fromEntries(passos.map((b) => [b.dataset.cfPasso, b]));
    const detalhes = Object.fromEntries([...painel.querySelectorAll('[data-cf-detalhe]')].map((d) => [d.dataset.cfDetalhe, d]));
    // ordem do estágio (a mesma do painel)
    const ordem = Object.values(detalhes).sort((a, b) => a.dataset.ordem - b.dataset.ordem).map((d) => d.dataset.cfDetalhe);
    const NS = 'http://www.w3.org/2000/svg';

    const estado = { atual: null, filtro: '', apresentando: false };

    // ── Setas ──────────────────────────────────────────────────────────────
    const setas = [];
    function desenharSetas() {
        setas.length = 0;
        svg.querySelectorAll('path.cf-seta').forEach((p) => p.remove());
        if (getComputedStyle(svg).display === 'none') return;
        const base = diagrama.getBoundingClientRect();
        const caixa = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
        };
        for (const origem of passos) {
            for (const id of (origem.dataset.depois || '').split(' ').filter(Boolean)) {
                const destino = porId[id];
                if (!destino) continue;
                const a = caixa(origem);
                const b = caixa(destino);
                let d;
                if (b.y >= a.y + a.h - 4) {
                    // para baixo: do meio de baixo ao meio de cima
                    const x1 = a.x + a.w / 2; const y1 = a.y + a.h;
                    const x2 = b.x + b.w / 2; const y2 = b.y - 2;
                    const curva = Math.max(18, (y2 - y1) / 2);
                    d = `M${x1},${y1} C${x1},${y1 + curva} ${x2},${y2 - curva} ${x2},${y2}`;
                } else {
                    // mesma altura: de lado a lado
                    const direita = b.x > a.x;
                    const x1 = direita ? a.x + a.w : a.x; const y1 = a.y + a.h / 2;
                    const x2 = direita ? b.x - 2 : b.x + b.w + 2; const y2 = b.y + b.h / 2;
                    const meio = (x1 + x2) / 2;
                    d = `M${x1},${y1} C${meio},${y1} ${meio},${y2} ${x2},${y2}`;
                }
                const caminho = document.createElementNS(NS, 'path');
                caminho.setAttribute('d', d);
                caminho.setAttribute('class', 'cf-seta');
                caminho.setAttribute('marker-end', 'url(#cf-ponta)');
                svg.appendChild(caminho);
                setas.push({ de: origem, para: destino, caminho });
            }
        }
        atualizarSetas();
    }

    function atualizarSetas() {
        for (const { de, para, caminho } of setas) {
            const ativa = estado.atual && (de.dataset.cfPasso === estado.atual || para.dataset.cfPasso === estado.atual);
            const doFiltro = !estado.filtro || de.dataset.papel === estado.filtro || para.dataset.papel === estado.filtro;
            caminho.classList.toggle('ativa', Boolean(ativa));
            caminho.classList.toggle('apagada', !ativa && !doFiltro);
        }
    }

    // ── Seleção ────────────────────────────────────────────────────────────
    function selecionar(id, { rolar = true, focarPainel = false, centralizar = false } = {}) {
        if (!porId[id]) return;
        estado.atual = id;
        for (const botao of passos) {
            botao.setAttribute('aria-pressed', String(botao.dataset.cfPasso === id));
            botao.classList.remove('cf-proximo');
        }
        for (const proximo of (porId[id].dataset.depois || '').split(' ').filter(Boolean)) porId[proximo]?.classList.add('cf-proximo');
        Object.values(detalhes).forEach((d) => d.classList.toggle('atual', d.dataset.cfDetalhe === id));
        painel.classList.add('com-passo');
        painel.scrollTop = 0;
        atualizarSetas();
        atualizarContador();
        history.replaceState(null, '', `#passo-${id}`);
        if (rolar) {
            const estreita = window.matchMedia('(max-width: 1179px)').matches;
            const alvo = estreita ? painel : porId[id];
            alvo.scrollIntoView({ behavior: movimento(), block: estreita ? 'start' : (centralizar ? 'center' : 'nearest') });
        }
        if (focarPainel) painel.focus({ preventScroll: true });
    }
    const movimento = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

    passos.forEach((botao) => botao.addEventListener('click', () => selecionar(botao.dataset.cfPasso)));
    // telas estreitas: o painel fica depois do fluxo
    const voltar = painel.querySelector('[data-cf-voltar]');
    voltar.hidden = false;
    voltar.addEventListener('click', () => {
        const botao = porId[estado.atual];
        if (!botao) return;
        botao.scrollIntoView({ behavior: movimento(), block: 'center' });
        botao.focus({ preventScroll: true });
    });
    painel.addEventListener('click', (evento) => {
        const link = evento.target.closest('[data-cf-ir]');
        if (!link) return;
        evento.preventDefault();
        selecionar(link.dataset.cfIr);
        porId[link.dataset.cfIr].focus({ preventScroll: true });
    });

    // ── Filtro por pessoa ──────────────────────────────────────────────────
    const botoesFiltro = [...raiz.querySelectorAll('[data-cf-papel]')];
    const resumos = [...raiz.querySelectorAll('[data-resumo-de]')];
    function filtrar(papel) {
        estado.filtro = papel;
        botoesFiltro.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cfPapel === papel)));
        resumos.forEach((r) => { r.hidden = r.dataset.resumoDe !== papel; });
        for (const alvo of [diagrama, desvios]) {
            if (papel) alvo.dataset.filtro = papel; else delete alvo.dataset.filtro;
        }
        passos.forEach((b) => b.classList.toggle('cf-do-filtro', b.dataset.papel === papel));
        raiz.querySelectorAll('.cf-desvio').forEach((d) => d.classList.toggle('cf-do-filtro', d.dataset.papeis.split(' ').includes(papel)));
        atualizarSetas();
        if (estado.apresentando) {
            const lista = sequencia();
            if (!lista.includes(estado.atual)) selecionar(lista[0]);
            atualizarContador();
        }
    }
    botoesFiltro.forEach((b) => b.addEventListener('click', () => filtrar(b.dataset.cfPapel)));

    // ── Apresentação ───────────────────────────────────────────────────────
    const iniciar = raiz.querySelector('[data-cf-iniciar]');
    const barra = raiz.querySelector('[data-cf-apresentar]');
    const contador = raiz.querySelector('[data-cf-contador]');
    iniciar.hidden = false;

    // com uma pessoa escolhida, percorre só os passos dela
    const sequencia = () => ordem.filter((id) => !estado.filtro || porId[id].dataset.papel === estado.filtro);
    function atualizarContador() {
        if (!estado.apresentando) return;
        const lista = sequencia();
        const i = lista.indexOf(estado.atual);
        contador.textContent = i >= 0 ? `Passo ${i + 1} de ${lista.length}` : `${lista.length} passos`;
        barra.querySelector('[data-cf-anterior]').disabled = i <= 0;
        barra.querySelector('[data-cf-proximo]').disabled = i >= lista.length - 1;
    }
    function andar(delta) {
        const lista = sequencia();
        const i = lista.indexOf(estado.atual);
        const proximo = lista[Math.min(lista.length - 1, Math.max(0, (i < 0 ? 0 : i + delta)))];
        if (proximo) selecionar(proximo);
    }
    function alternarApresentacao(ligar) {
        estado.apresentando = ligar;
        barra.hidden = !ligar;
        iniciar.hidden = ligar;
        if (ligar) {
            const lista = sequencia();
            selecionar(lista.includes(estado.atual) ? estado.atual : lista[0]);
            barra.querySelector('[data-cf-proximo]').focus();
        } else {
            iniciar.focus();
        }
    }
    iniciar.addEventListener('click', () => alternarApresentacao(true));
    barra.querySelector('[data-cf-parar]').addEventListener('click', () => alternarApresentacao(false));
    barra.querySelector('[data-cf-anterior]').addEventListener('click', () => andar(-1));
    barra.querySelector('[data-cf-proximo]').addEventListener('click', () => andar(1));
    document.addEventListener('keydown', (evento) => {
        if (!estado.apresentando || evento.altKey || evento.ctrlKey || evento.metaKey) return;
        if (evento.target.closest('input, textarea, select')) return;
        if (evento.key === 'ArrowRight' || evento.key === 'PageDown') { evento.preventDefault(); andar(1); }
        if (evento.key === 'ArrowLeft' || evento.key === 'PageUp') { evento.preventDefault(); andar(-1); }
        if (evento.key === 'Escape') alternarApresentacao(false);
    });

    // ── Alturas do que fica fixo no topo (cabeçalho do site e filtros) ─────
    const cabecalhoSite = document.querySelector('.site-header');
    const controles = raiz.querySelector('.cf-controles');
    function medirTopo() {
        const fixo = cabecalhoSite && getComputedStyle(cabecalhoSite).position === 'sticky';
        raiz.style.setProperty('--cf-topo', `${fixo ? Math.round(cabecalhoSite.getBoundingClientRect().height) : 0}px`);
        const controlesFixos = getComputedStyle(controles).position === 'sticky';
        raiz.style.setProperty('--cf-controles', `${controlesFixos ? Math.round(controles.getBoundingClientRect().height) : 0}px`);
    }
    if ('ResizeObserver' in window) {
        const observador = new ResizeObserver(medirTopo);
        observador.observe(controles);
        if (cabecalhoSite) observador.observe(cabecalhoSite);
    }
    window.addEventListener('resize', medirTopo);
    medirTopo();

    // ── Início ─────────────────────────────────────────────────────────────
    let agendado = null;
    const redesenhar = () => { cancelAnimationFrame(agendado); agendado = requestAnimationFrame(desenharSetas); };
    if ('ResizeObserver' in window) new ResizeObserver(redesenhar).observe(diagrama);
    window.addEventListener('resize', redesenhar);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redesenhar);
    desenharSetas();

    // link direto para um passo: /como-funciona#passo-<id>
    const passoDoEndereco = () => decodeURIComponent(location.hash.replace(/^#passo-/, ''));
    window.addEventListener('hashchange', () => { if (porId[passoDoEndereco()] && passoDoEndereco() !== estado.atual) selecionar(passoDoEndereco()); });
    // depois do salto nativo do navegador até a âncora, para centralizar o passo
    const inicial = () => setTimeout(() => { if (porId[passoDoEndereco()]) selecionar(passoDoEndereco(), { centralizar: true }); }, 0);
    if (document.readyState === 'complete') inicial(); else window.addEventListener('load', inicial);
})();
