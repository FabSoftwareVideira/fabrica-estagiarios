// ─── main.js ──────────────────────────────────────────────────────────────
// Comportamento global do front-end (menu mobile e interações das telas).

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

    const horaInicio = document.getElementById('hora_inicio');
    const horaFim = document.getElementById('hora_fim');
    const horasCalculadas = document.getElementById('horas');

    if (horaInicio && horaFim && horasCalculadas) {
        const minutosDoDia = (valor) => {
            const correspondencia = valor.match(/^(\d{2}):(\d{2})$/);
            if (!correspondencia) return null;
            return Number(correspondencia[1]) * 60 + Number(correspondencia[2]);
        };

        const calcularHoras = () => {
            horaFim.setCustomValidity('');
            horasCalculadas.value = '';
            if (!horaInicio.value || !horaFim.value) return;

            const inicio = minutosDoDia(horaInicio.value);
            const fim = minutosDoDia(horaFim.value);
            if (inicio === null || fim === null || fim <= inicio) {
                horaFim.setCustomValidity('O horário final deve ser posterior ao horário inicial.');
                return;
            }

            const duracaoMinutos = fim - inicio;
            if (duracaoMinutos > 6 * 60) {
                horaFim.setCustomValidity('Cada atividade pode ter no máximo 6 horas.');
                return;
            }

            horasCalculadas.value = (duracaoMinutos / 60).toFixed(2);
        };

        horaInicio.addEventListener('input', calcularHoras);
        horaFim.addEventListener('input', calcularHoras);
        horaInicio.addEventListener('change', calcularHoras);
        horaFim.addEventListener('change', calcularHoras);
        calcularHoras();
    }

    const descricaoAtividade = document.getElementById('descricao');
    const contadorDescricao = document.getElementById('descricao-contador');
    if (descricaoAtividade && contadorDescricao) {
        const atualizarContador = () => {
            contadorDescricao.textContent = `${descricaoAtividade.value.length}/140 caracteres`;
        };
        descricaoAtividade.addEventListener('input', atualizarContador);
        atualizarContador();
    }

    // impede supervisor e orientador de serem o mesmo professor
    // (checagem "de verdade" fica no servidor, isso aqui é só feedback rápido)
    const supervisorSelect = document.getElementById('supervisor');
    const orientadorSelect = document.getElementById('orientador');

    if (supervisorSelect && orientadorSelect) {
        const form = supervisorSelect.closest('form');

        const validarMesmoProfessor = () => {
            const mesmo = supervisorSelect.value && supervisorSelect.value === orientadorSelect.value;
            orientadorSelect.setCustomValidity(mesmo ? 'Supervisor e orientador não podem ser o mesmo professor.' : '');
            return !mesmo;
        };

        supervisorSelect.addEventListener('change', validarMesmoProfessor);
        orientadorSelect.addEventListener('change', validarMesmoProfessor);

        if (form) {
            form.addEventListener('submit', (e) => {
                // botões secundários (ex.: "Arquivar") não devem ser bloqueados por essa checagem
                const submitter = e.submitter;
                if (submitter && submitter.formNoValidate) return;

                if (!validarMesmoProfessor()) {
                    e.preventDefault();
                    orientadorSelect.reportValidity();
                }
            });
        }
    }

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

    // calcula a nota final da FAA enquanto o aluno preenche as notas
    const notasFaa = document.querySelectorAll('[data-faa-nota]');
    const mediaFaa = document.getElementById('faa-media');

    if (notasFaa.length > 0 && mediaFaa) {
        const atualizarMedia = () => {
            const soma = Array.from(notasFaa).reduce((total, input) => {
                const nota = Number(input.value);
                return total + (Number.isFinite(nota) ? nota : 0);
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
});

// ─── Recursos novos: contraste, tabelas no celular, calendário e ata ─────────

document.addEventListener('DOMContentLoaded', () => {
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

    document.querySelectorAll('[data-calendario]').forEach(iniciarCalendario);
    document.querySelectorAll('[data-ata]').forEach(iniciarAta);
    document.querySelectorAll('[data-mascara]').forEach(iniciarMascaraDocumento);
    document.querySelectorAll('[data-estagio-concedente]').forEach(iniciarCamposEstagio);
    document.querySelectorAll('[data-wizard]').forEach(iniciarWizard);
});

// CPF e CNPJ formatados enquanto se digita. data-mascara="cpf" aceita só CPF;
// "cpf-cnpj" vira CNPJ a partir do 12º número. O servidor aceita com ou sem pontuação.
function formatarDocumento(valor, tipo) {
    const d = String(valor).replace(/\D/g, '').slice(0, tipo === 'cpf' ? 11 : 14);
    // [início, fim, separador antes do trecho]
    const trechos = d.length <= 11
        ? [[0, 3, ''], [3, 6, '.'], [6, 9, '.'], [9, 11, '-']]
        : [[0, 2, ''], [2, 5, '.'], [5, 8, '.'], [8, 12, '/'], [12, 14, '-']];
    return trechos.map(([inicio, fim, separador]) => (d.length > inicio ? separador + d.slice(inicio, fim) : '')).join('');
}

function iniciarMascaraDocumento(campo) {
    const tipo = campo.dataset.mascara;
    const aplicar = () => {
        const posicaoNoFim = campo.selectionStart === campo.value.length;
        campo.value = formatarDocumento(campo.value, tipo);
        if (posicaoNoFim) campo.setSelectionRange(campo.value.length, campo.value.length);
    };
    campo.addEventListener('input', aplicar);
    if (campo.value) aplicar();
}

// Etapa da concedente no formulário do estágio: documento da concedente escolhida,
// CPF do supervisor (já preenchido quando está no cadastro dele), remuneração
// travada no estágio obrigatório e contador das atividades previstas.
function iniciarCamposEstagio(bloco) {
    const form = bloco.closest('form') || document;
    const concedente = bloco.querySelector('[data-concedente-select]');
    const documento = bloco.querySelector('[data-concedente-documento]');
    const atualizarDocumento = () => {
        const opcao = concedente.options[concedente.selectedIndex];
        documento.textContent = opcao && opcao.dataset.documento ? (opcao.dataset.documento.length > 14 ? 'CNPJ ' : 'CPF ') + opcao.dataset.documento : '';
    };
    concedente.addEventListener('change', atualizarDocumento);
    atualizarDocumento();

    const supervisor = bloco.querySelector('[data-supervisor-select]');
    const caixaCpf = bloco.querySelector('[data-supervisor-cpf]');
    const cpf = caixaCpf.querySelector('input');
    const exigirCpf = concedente.required;
    let cpfAutomatico = '';
    const atualizarSupervisor = (trocou) => {
        const opcao = supervisor.options[supervisor.selectedIndex];
        const escolhido = Boolean(supervisor.value);
        caixaCpf.hidden = !escolhido;
        cpf.disabled = !escolhido;
        cpf.required = escolhido && exigirCpf;
        // traz o CPF do cadastro do supervisor, sem apagar o que a pessoa digitou
        if (trocou && escolhido && (!cpf.value || cpf.value === cpfAutomatico)) {
            cpfAutomatico = (opcao && opcao.dataset.cpf) || '';
            cpf.value = cpfAutomatico;
        }
    };
    supervisor.addEventListener('change', () => atualizarSupervisor(true));
    atualizarSupervisor(!cpf.value);

    const remunerado = bloco.querySelector('[data-remunerado] input');
    const aviso = bloco.querySelector('[data-remunerado-aviso]');
    const atualizarTipo = () => {
        const tipo = form.querySelector('input[name="tipo_estagio"]:checked');
        const obrigatorio = Boolean(tipo && tipo.value === 'obrigatorio');
        if (obrigatorio) remunerado.checked = false;
        remunerado.disabled = obrigatorio;
        aviso.hidden = !obrigatorio;
    };
    bloco.querySelectorAll('input[name="tipo_estagio"]').forEach((r) => r.addEventListener('change', atualizarTipo));
    atualizarTipo();

    const atividades = bloco.querySelector('[data-limite-contador]');
    const saida = bloco.querySelector('[data-contador-saida]');
    const contar = () => { saida.textContent = `${atividades.value.length}/${atividades.maxLength} caracteres.`; };
    atividades.addEventListener('input', contar);
    contar();
}

function formatarNumero(valor, casas = 2) {
    if (valor === null || valor === undefined || Number.isNaN(valor)) return '—';
    return Number(valor).toFixed(casas).replace('.', ',');
}

function iniciarCalendario(el) {
    const dados = JSON.parse(el.querySelector('[data-cal-dados]').textContent || '[]');
    const horariosTrabalho = JSON.parse(el.querySelector('[data-cal-horarios]').textContent || '{}');
    const modo = el.dataset.modo;
    const hoje = el.dataset.hoje;
    const podeRegistrar = el.dataset.podeRegistrar === '1';
    const grade = el.querySelector('[data-cal-grade]');
    const titulo = el.querySelector('[data-cal-titulo]');
    const contexto = el.closest('section, .card') || document;
    const painel = contexto.querySelector('[data-cal-painel]');
    const campoData = modo === 'selecionar' ? document.getElementById('data') : null;
    const linhasTabela = document.querySelectorAll('tr[data-dia]');
    const avisoFiltro = document.querySelector('[data-cal-filtro]');

    const porDia = new Map();
    dados.forEach((a) => {
        const dia = porDia.get(a.data) || { horas: 0, itens: [], validada: false, invalidada: false };
        dia.horas += a.horas;
        dia.itens.push(a);
        if (a.status === 'validada') dia.validada = true;
        if (a.status === 'invalidada') dia.invalidada = true;
        porDia.set(a.data, dia);
    });

    const iso = (ano, mes, dia) => `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    const dataDe = (texto) => { const [a, m, d] = texto.split('-').map(Number); return new Date(a, m - 1, d); };
    const ehDomingo = (data) => data.getDay() === 0;
    const formatarHoras = (h) => String(Number(h.toFixed(2))).replace('.', ',');

    let selecionado = el.dataset.selecionado || (campoData && campoData.value) || '';
    const base = dataDe(selecionado || hoje);
    let visivel = { ano: base.getFullYear(), mes: base.getMonth() };

    function atualizarPainel() {
        if (!painel) return;
        painel.replaceChildren();
        if (!selecionado) { painel.hidden = true; return; }

        const data = dataDe(selecionado);
        const dia = porDia.get(selecionado);
        const nome = data.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

        const linha = document.createElement('p');
        const forte = document.createElement('strong');
        forte.textContent = nome;
        linha.append(forte);

        const domingo = ehDomingo(data);
        const horarioPlanejado = horariosTrabalho[String(data.getDay())];
        const horas = dia ? dia.horas : 0;
        const restam = Math.max(0, 6 - horas);
        if (domingo) {
            linha.append(' — domingo: não dá para registrar horas.');
        } else if (!dia) {
            linha.append(' — nenhuma atividade ainda. Você pode registrar até 6h.');
        } else if (restam === 0) {
            linha.append(` — ${formatarHoras(horas)}h registradas. O limite de 6h do dia foi atingido.`);
        } else {
            linha.append(` — ${formatarHoras(horas)}h registradas, restam ${formatarHoras(restam)}h.`);
        }
        if (horarioPlanejado) {
            linha.append(` Horário planejado: ${horarioPlanejado.inicio}–${horarioPlanejado.fim}.`);
        } else if (!domingo && Object.keys(horariosTrabalho).length > 0) {
            linha.append(' Este dia não está na escala planejada; ainda assim, o registro é permitido.');
        }
        painel.append(linha);

        if (dia) {
            const lista = document.createElement('ul');
            lista.className = 'dia-lista';
            dia.itens.forEach((a) => {
                const item = document.createElement('li');
                const hora = document.createElement('time');
                hora.textContent = a.inicio && a.fim ? `${a.inicio}–${a.fim}` : `${formatarHoras(a.horas)}h`;
                const texto = document.createElement('span');
                const rotulo = { validada: 'validada', pendente: 'aguardando validação', invalidada: 'invalidada' }[a.status] || '';
                texto.textContent = `${a.descricao} (${rotulo})`;
                item.append(hora, texto);
                lista.append(item);
            });
            painel.append(lista);
        }

        if (modo === 'ver' && podeRegistrar && !domingo && restam > 0) {
            const link = document.createElement('a');
            link.href = `/aluno/nova-atividade?data=${selecionado}`;
            link.className = 'btn btn-success btn-sm';
            link.style.marginTop = '10px';
            link.textContent = 'Registrar atividade neste dia';
            painel.append(link);
        }
        painel.hidden = false;
    }

    function filtrarTabela() {
        if (modo !== 'ver') return;
        linhasTabela.forEach((linha) => { linha.hidden = Boolean(selecionado) && linha.dataset.dia !== selecionado; });
        if (avisoFiltro) avisoFiltro.hidden = !selecionado;
    }

    function selecionar(valor) {
        selecionado = valor;
        if (campoData && campoData.value !== valor) {
            campoData.value = valor;
            campoData.dispatchEvent(new Event('change', { bubbles: true }));
        }
        desenhar();
        atualizarPainel();
        filtrarTabela();
    }

    function desenhar() {
        const { ano, mes } = visivel;
        titulo.textContent = new Date(ano, mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        grade.replaceChildren();

        ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].forEach((letra, i) => {
            const cab = document.createElement('div');
            cab.className = `cal-semana${i === 0 || i === 6 ? ' fim' : ''}`;
            cab.textContent = letra;
            cab.setAttribute('aria-hidden', 'true');
            grade.append(cab);
        });

        const primeiro = new Date(ano, mes, 1).getDay();
        for (let i = 0; i < primeiro; i += 1) {
            const vazio = document.createElement('span');
            vazio.className = 'cal-dia fora';
            grade.append(vazio);
        }

        const totalDias = new Date(ano, mes + 1, 0).getDate();
        for (let d = 1; d <= totalDias; d += 1) {
            const chave = iso(ano, mes, d);
            const data = new Date(ano, mes, d);
            const dia = porDia.get(chave);
            const domingo = ehDomingo(data);
            const horarioPlanejado = horariosTrabalho[String(data.getDay())];

            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'cal-dia';
            if (domingo) botao.classList.add('fim-semana');
            if (horarioPlanejado) botao.classList.add('dia-planejado');
            if (chave === hoje) botao.classList.add('hoje');
            if (chave === selecionado) botao.classList.add('selecionado');
            if (dia && dia.validada) botao.classList.add('tem-validada');
            if (dia && dia.invalidada) botao.classList.add('tem-invalidada');
            if (dia && dia.horas >= 6) botao.classList.add('lotado');

            const numero = document.createElement('span');
            numero.textContent = String(d);
            botao.append(numero);
            if (dia) {
                const chip = document.createElement('span');
                chip.className = 'cal-horas';
                chip.textContent = `${formatarHoras(dia.horas)}h`;
                botao.append(chip);
            }

            const longa = data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
            const escala = horarioPlanejado ? `, horário planejado ${horarioPlanejado.inicio} às ${horarioPlanejado.fim}` : '';
            botao.title = horarioPlanejado ? `Horário planejado: ${horarioPlanejado.inicio}–${horarioPlanejado.fim}` : '';
            botao.setAttribute('aria-label', `${longa}${dia ? `, ${formatarHoras(dia.horas)} horas registradas` : ''}${escala}${domingo ? ', domingo, não permite registro' : ''}`);
            botao.setAttribute('aria-pressed', String(chave === selecionado));

            if (domingo && modo === 'selecionar') {
                botao.setAttribute('aria-disabled', 'true');
            } else {
                botao.addEventListener('click', () => {
                    selecionar(modo === 'ver' && chave === selecionado ? '' : chave);
                });
            }
            grade.append(botao);
        }
    }

    el.querySelectorAll('[data-cal]').forEach((botao) => {
        botao.addEventListener('click', () => {
            const acao = botao.dataset.cal;
            if (acao === 'hoje') {
                const h = dataDe(hoje);
                visivel = { ano: h.getFullYear(), mes: h.getMonth() };
            } else {
                const novo = new Date(visivel.ano, visivel.mes + (acao === 'proximo' ? 1 : -1), 1);
                visivel = { ano: novo.getFullYear(), mes: novo.getMonth() };
            }
            desenhar();
        });
    });

    // digitar a data no campo também atualiza o calendário
    if (campoData) {
        campoData.addEventListener('change', () => {
            if (campoData.value && campoData.value !== selecionado) {
                selecionado = campoData.value;
                const nova = dataDe(selecionado);
                visivel = { ano: nova.getFullYear(), mes: nova.getMonth() };
                desenhar();
                atualizarPainel();
            }
        });
    }

    const limpar = document.querySelector('[data-cal-limpar]');
    if (limpar) limpar.addEventListener('click', () => selecionar(''));

    desenhar();
    atualizarPainel();
    filtrarTabela();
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

// ─── Aprovação em etapas (primeira aprovação do estudante) ──────────────────
// Um único formulário dividido em passos; sem JavaScript todos os passos
// aparecem juntos e o envio funciona igual.
function iniciarWizard(form) {
    const passos = Array.from(form.querySelectorAll('[data-passo]'));
    const etapas = form.querySelector('[data-wizard-etapas]');
    const erro = form.querySelector('[data-wizard-erro]');
    const voltar = form.querySelector('[data-wizard-voltar]');
    const avancar = form.querySelector('[data-wizard-avancar]');
    const enviar = form.querySelector('[data-wizard-enviar]');
    const resumo = form.querySelector('[data-wizard-resumo]');
    if (passos.length < 2 || !etapas || !voltar || !avancar || !enviar) return;

    let atual = 0;
    form.noValidate = true; // a validação é feita passo a passo
    form.classList.add('wizard-ativo');
    passos.forEach((passo) => { passo.hidden = false; });
    etapas.hidden = false;

    const marcadores = passos.map((passo, indice) => {
        const item = document.createElement('li');
        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'wizard-etapa';
        const numero = document.createElement('span');
        numero.className = 'wizard-etapa-numero';
        numero.textContent = String(indice + 1);
        const nome = document.createElement('span');
        nome.className = 'wizard-etapa-nome';
        nome.textContent = passo.dataset.titulo || `Passo ${indice + 1}`;
        botao.append(numero, nome);
        // só dá para voltar a passos já visitados; avançar exige validar
        botao.addEventListener('click', () => { if (indice < atual) mostrar(indice); });
        item.append(botao);
        etapas.append(item);
        return botao;
    });

    const mostrarErro = (mensagem) => {
        if (!erro) return;
        erro.textContent = mensagem || '';
        erro.hidden = !mensagem;
    };

    const minutos = (valor) => Number(valor.slice(0, 2)) * 60 + Number(valor.slice(3));

    // mesmas regras do servidor, para o erro aparecer no passo certo
    function validarHorarios(passo) {
        const dias = Array.from(passo.querySelectorAll('input[name="dias_trabalho"]:checked'));
        if (dias.length === 0) return passo.hasAttribute('data-horarios-opcionais') ? '' : 'Selecione ao menos um dia de trabalho.';
        let semana = 0;
        for (const dia of dias) {
            const inicio = form.querySelector(`[name="horario_inicio_${dia.value}"]`).value;
            const fim = form.querySelector(`[name="horario_fim_${dia.value}"]`).value;
            if (!inicio || !fim) return 'Informe entrada e saída para cada dia selecionado.';
            const duracao = minutos(fim) - minutos(inicio);
            if (duracao <= 0) return 'O horário de saída deve ser posterior ao de entrada.';
            if (duracao > 6 * 60) return 'A jornada planejada não pode ultrapassar 6 horas por dia.';
            semana += duracao;
        }
        if (semana > 30 * 60) return `A jornada planejada soma ${String(Math.round((semana / 60) * 10) / 10).replace('.', ',')} horas na semana; o limite é de 30 horas semanais.`;
        return '';
    }

    // devolve a mensagem de erro do passo ('' quando está tudo certo)
    function validar(indice) {
        const passo = passos[indice];
        const invalido = Array.from(passo.querySelectorAll('input, select, textarea')).find((campo) => !campo.checkValidity());
        if (invalido) {
            mostrarErro('');
            invalido.reportValidity();
            return false;
        }
        let mensagem = '';
        const orientador = form.querySelector('[name="orientador_id"]');
        const supervisor = form.querySelector('[name="supervisor_id"]');
        if (supervisor && passo.contains(supervisor) && supervisor.value && orientador && supervisor.value === orientador.value) {
            mensagem = 'Supervisor e orientador não podem ser a mesma pessoa.';
        }
        if (!mensagem && passo.hasAttribute('data-passo-horarios')) mensagem = validarHorarios(passo);
        // regras declaradas no próprio campo: valor diferente de outro campo / horário depois de outro
        passo.querySelectorAll('[data-diferente-de], [data-depois-de]').forEach((campo) => {
            if (mensagem || !campo.value) return;
            const igual = campo.dataset.diferenteDe && form.querySelector(campo.dataset.diferenteDe);
            const antes = campo.dataset.depoisDe && form.querySelector(campo.dataset.depoisDe);
            if (igual && igual.value === campo.value) mensagem = campo.dataset.diferenteMsg || 'Escolha valores diferentes.';
            else if (antes && antes.value && campo.value <= antes.value) mensagem = campo.dataset.depoisMsg || 'Revise os horários.';
        });
        mostrarErro(mensagem);
        return !mensagem;
    }

    function linhaResumo(rotulo, valor) {
        const bloco = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = rotulo;
        const dd = document.createElement('dd');
        dd.textContent = valor;
        bloco.append(dt, dd);
        return bloco;
    }

    function montarResumo() {
        if (!resumo) return;
        resumo.replaceChildren();
        const gruposVistos = new Set();
        form.querySelectorAll('[data-resumo]').forEach((campo) => {
            // campos de uma opção não escolhida (blocos escondidos)
            if (campo.disabled && (campo.closest('[hidden]') || campo.type !== 'checkbox')) return;
            // grupo de opções: uma linha só, com a marcada
            if (campo.type === 'radio') {
                if (gruposVistos.has(campo.name)) return;
                gruposVistos.add(campo.name);
                const marcada = form.querySelector(`input[name="${campo.name}"]:checked`);
                const rotulo = marcada && marcada.closest('label');
                const texto = rotulo ? (rotulo.querySelector('strong') || rotulo.querySelector('span')).textContent.trim() : '';
                resumo.append(linhaResumo(campo.dataset.resumo, texto || '—'));
                return;
            }
            let valor = campo.tagName === 'SELECT'
                ? (campo.value ? campo.options[campo.selectedIndex].textContent.trim() : '')
                : (campo.type === 'checkbox' ? (campo.checked ? (campo.dataset.resumoSim || 'Sim') : '') : campo.value.trim());
            if (valor && campo.type === 'date') valor = valor.split('-').reverse().join('/');
            if (valor && campo.dataset.resumoSufixo) valor += campo.dataset.resumoSufixo;
            resumo.append(linhaResumo(campo.dataset.resumo, valor || campo.dataset.resumoVazio || '—'));
        });
        if (!form.querySelector('input[name="dias_trabalho"]')) return;
        const horarios = linhaResumo('Dias e horários', '');
        horarios.classList.add('wizard-resumo-horarios');
        const dd = horarios.querySelector('dd');
        form.querySelectorAll('input[name="dias_trabalho"]:checked').forEach((dia) => {
            const inicio = form.querySelector(`[name="horario_inicio_${dia.value}"]`).value;
            const fim = form.querySelector(`[name="horario_fim_${dia.value}"]`).value;
            const linha = document.createElement('span');
            linha.textContent = `${dia.closest('label').textContent.trim()}, ${inicio}–${fim}`;
            dd.append(linha);
        });
        if (!dd.childElementCount) dd.textContent = 'Definir depois';
        resumo.append(horarios);
    }

    function mostrar(indice, focar = true) {
        atual = indice;
        // guarda a etapa para o rascunho reabrir no mesmo ponto
        const campoPasso = form.querySelector('input[type="hidden"][name="passo"]');
        if (campoPasso) campoPasso.value = String(indice);
        mostrarErro('');
        const ultimo = atual === passos.length - 1;
        if (ultimo) montarResumo();
        passos.forEach((passo, i) => passo.classList.toggle('wizard-atual', i === atual));
        marcadores.forEach((botao, i) => {
            botao.classList.toggle('atual', i === atual);
            botao.classList.toggle('feito', i < atual);
            botao.disabled = i > atual;
            if (i === atual) botao.setAttribute('aria-current', 'step');
            else botao.removeAttribute('aria-current');
        });
        voltar.hidden = atual === 0;
        avancar.hidden = ultimo;
        enviar.hidden = !ultimo;
        if (focar) {
            const titulo = passos[atual].querySelector('h2, legend');
            if (titulo) {
                titulo.tabIndex = -1;
                titulo.focus({ preventScroll: true });
            }
            form.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
    }

    avancar.addEventListener('click', () => { if (validar(atual)) mostrar(atual + 1); });
    voltar.addEventListener('click', () => mostrar(atual - 1));

    // Enter num campo avança o passo em vez de enviar o formulário incompleto
    form.addEventListener('submit', (evento) => {
        // botões como "Salvar rascunho" enviam o formulário como está, em qualquer etapa
        if (evento.submitter && evento.submitter.hasAttribute('data-wizard-livre')) return;
        if (atual < passos.length - 1) {
            evento.preventDefault();
            if (validar(atual)) mostrar(atual + 1);
            return;
        }
        for (let i = 0; i < passos.length - 1; i += 1) {
            if (!validar(i)) {
                evento.preventDefault();
                mostrar(i);
                validar(i);
                return;
            }
        }
    });

    // preencher um horário marca o dia correspondente
    form.querySelectorAll('.horario-trabalho-dia').forEach((dia) => {
        const caixa = dia.querySelector('input[name="dias_trabalho"]');
        dia.querySelectorAll('input[type="time"]').forEach((campo) => {
            campo.addEventListener('input', () => { if (campo.value && caixa) caixa.checked = true; });
        });
    });

    // depois de um erro do servidor o fluxo pode reabrir num passo adiante
    const inicio = Number(form.dataset.wizardInicio) || 0;
    mostrar(Math.min(Math.max(inicio, 0), passos.length - 1), false);
}
