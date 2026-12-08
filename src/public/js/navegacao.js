// Comportamento comum a todas as telas: menu, abas, contraste, tabelas, confirmações e janelas.
document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.querySelector('.nav-toggle');
    const nav = document.querySelector('.main-nav');

    if (toggle && nav) {
        toggle.addEventListener('click', () => {
            const isOpen = nav.classList.toggle('open');
            toggle.setAttribute('aria-expanded', String(isOpen));
        });

        // fecha o menu ao clicar em um link (útil no mobile)
        nav.querySelectorAll('a').forEach((link) => {
            link.addEventListener('click', () => {
                nav.classList.remove('open');
                toggle.setAttribute('aria-expanded', 'false');
            });
        });
    }

    // dropdown do perfil (perfil, administração e sair)
    const menuMobile = window.matchMedia('(max-width: 960px)');

    document.querySelectorAll('[data-user-menu]').forEach((menu) => {
        const botao = menu.querySelector('.nav-user-toggle');
        const dropdown = menu.querySelector('.nav-user-dropdown');
        if (!botao || !dropdown) return;

        // no mobile os itens ficam sempre visíveis, como uma lista do menu
        const noMobile = () => menuMobile.matches;

        const fechar = () => {
            dropdown.hidden = true;
            botao.setAttribute('aria-expanded', 'false');
        };

        const ajustarModo = () => {
            if (noMobile()) {
                dropdown.hidden = false;
                botao.setAttribute('aria-expanded', 'true');
            } else {
                fechar();
            }
        };

        botao.addEventListener('click', (evento) => {
            evento.stopPropagation();
            if (noMobile()) return;
            const abrir = dropdown.hidden;
            dropdown.hidden = !abrir;
            botao.setAttribute('aria-expanded', String(abrir));
        });

        menu.querySelectorAll('.nav-user-item').forEach((item) => item.addEventListener('click', () => {
            if (!noMobile()) fechar();
        }));

        document.addEventListener('click', (evento) => {
            if (!noMobile() && !menu.contains(evento.target)) fechar();
        });

        document.addEventListener('keydown', (evento) => {
            if (!noMobile() && evento.key === 'Escape' && !dropdown.hidden) {
                fechar();
                botao.focus();
            }
        });

        if (typeof menuMobile.addEventListener === 'function') {
            menuMobile.addEventListener('change', ajustarModo);
        } else if (typeof menuMobile.addListener === 'function') {
            menuMobile.addListener(ajustarModo);
        }
        ajustarModo();
    });

    // sino de notificações: fecha ao clicar fora ou com Esc
    document.querySelectorAll('[data-sino]').forEach((sino) => {
        document.addEventListener('click', (evento) => {
            if (!sino.contains(evento.target)) sino.open = false;
        });
        document.addEventListener('keydown', (evento) => {
            if (evento.key !== 'Escape' || !sino.open) return;
            sino.open = false;
            sino.querySelector('summary').focus();
        });
    });

    document.querySelectorAll('[data-dashboard-tabs]').forEach((tabContainer) => {
        const tabs = Array.from(tabContainer.querySelectorAll('[role="tab"]'));

        const ativarAba = (abaAtiva, moverFoco = false) => {
            tabs.forEach((tab) => {
                const ativa = tab === abaAtiva;
                tab.setAttribute('aria-selected', String(ativa));
                tab.tabIndex = ativa ? 0 : -1;
                tab.classList.toggle('is-active', ativa);

                const painel = document.getElementById(tab.getAttribute('aria-controls'));
                if (painel) painel.hidden = !ativa;
            });

            if (moverFoco) abaAtiva.focus();
        };

        tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => ativarAba(tab));
            tab.addEventListener('keydown', (event) => {
                let proximoIndice;
                if (event.key === 'ArrowRight') proximoIndice = (index + 1) % tabs.length;
                else if (event.key === 'ArrowLeft') proximoIndice = (index - 1 + tabs.length) % tabs.length;
                else if (event.key === 'Home') proximoIndice = 0;
                else if (event.key === 'End') proximoIndice = tabs.length - 1;
                else return;

                event.preventDefault();
                ativarAba(tabs[proximoIndice], true);
            });
        });

        const selecionada = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
        if (selecionada) ativarAba(selecionada);
    });

    // filtros em formato de botão (checkbox) aplicam na hora
    document.querySelectorAll('[data-auto-submit]').forEach((input) => {
        input.addEventListener('change', () => {
            if (input.form) input.form.requestSubmit();
        });
    });

    // preenche a barra de progresso de acordo com o percentual
    document.querySelectorAll('.progress-bar[data-percent], .progress-pending[data-percent]').forEach((bar) => {
        bar.style.width = `${bar.dataset.percent}%`;
    });

    // alto contraste (lembra a escolha neste navegador)
    document.querySelectorAll('[data-contraste]').forEach((botao) => {
        const raiz = document.documentElement;
        botao.setAttribute('aria-pressed', String(raiz.classList.contains('alto-contraste')));
        botao.addEventListener('click', () => {
            const ligado = raiz.classList.toggle('alto-contraste');
            botao.setAttribute('aria-pressed', String(ligado));
            try { localStorage.setItem('contraste', ligado ? '1' : '0'); } catch (e) { /* sem armazenamento */ }
        });
    });

    // no celular as tabelas viram cartões: cada célula ganha o título da coluna
    document.querySelectorAll('.table-wrap table').forEach((tabela) => {
        const titulos = Array.from(tabela.querySelectorAll('thead th')).map((th) => {
            const copia = th.cloneNode(true);
            copia.querySelectorAll('.sort-icon').forEach((icone) => icone.remove());
            return copia.textContent.trim();
        });
        tabela.querySelectorAll('tbody tr').forEach((linha) => {
            Array.from(linha.children).forEach((celula, i) => {
                if (!celula.hasAttribute('data-label') && titulos[i]) celula.setAttribute('data-label', titulos[i]);
            });
        });
    });

    // confirmação antes de ações importantes
    document.addEventListener('click', (evento) => {
        const alvo = evento.target.closest('[data-confirmar]');
        if (alvo && !window.confirm(alvo.dataset.confirmar)) evento.preventDefault();
    });

    // janelas de detalhes (<dialog>): abrir pelo botão, fechar clicando fora
    document.addEventListener('click', (evento) => {
        const gatilho = evento.target.closest('[data-abrir-modal]');
        if (gatilho) {
            const janela = document.getElementById(gatilho.dataset.abrirModal);
            if (janela && typeof janela.showModal === 'function') janela.showModal();
            return;
        }
        if (evento.target instanceof HTMLDialogElement && evento.target.open) evento.target.close();
    });
});
