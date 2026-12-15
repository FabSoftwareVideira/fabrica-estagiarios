// Calendário mensal das atividades (partials/calendario.ejs).
function iniciarCalendario(el) {
    const dados = JSON.parse(el.querySelector('[data-cal-dados]').textContent || '[]');
    const textoHorario = h => (h.turnos || [h]).map(t => t.inicio + '–' + t.fim).join(', ');
    const horariosTrabalho = JSON.parse(el.querySelector('[data-cal-horarios]').textContent || '{}');
    const jsonEscala = el.querySelector('[data-cal-escala]');
    const escalaRegistrada = jsonEscala ? JSON.parse(jsonEscala.textContent) : null;
    const turnoPlanejado = (iso, data) => escalaRegistrada
        ? { turnos: window.escalaAtividade.turnosNaData(escalaRegistrada, iso) }
        : horariosTrabalho[String(data.getDay())];
    const modo = el.dataset.modo;
    const hoje = el.dataset.hoje;
    const podeRegistrar = el.dataset.podeRegistrar === '1';
    const grade = el.querySelector('[data-cal-grade]');
    const titulo = el.querySelector('[data-cal-titulo]');
    const contexto = el.closest('section, .card') || document;
    const painel = contexto.querySelector('[data-cal-painel]');
    const campoData = modo === 'selecionar' ? document.getElementById('data') : null;
    const campoLista = 'selecaoMultipla' in el.dataset ? document.getElementById('datas-atividade') : null;
    const resumoSelecao = campoLista ? document.querySelector('[data-dias-atividade]') : null;
    const diasMarcados = campoLista ? new Set(JSON.parse(campoLista.value || '[]')) : null;
    if (campoLista) campoLista.disabled = false;
    const linhasTabela = document.querySelectorAll('tr[data-dia]');
    const avisoFiltro = document.querySelector('[data-cal-filtro]');
    const botoesNova = modo === 'ver' && podeRegistrar ? document.querySelectorAll('[data-nova-atividade-calendario]') : [];
    const urlNovaAtividade = dia => '/aluno/nova-atividade' + (dia ? '?data=' + encodeURIComponent(dia) : '');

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
        const horarioPlanejado = turnoPlanejado(selecionado, data);
        const diaDisponivel = escalaRegistrada ? Boolean(horarioPlanejado.turnos.length) : !domingo;
        const horas = dia ? dia.horas : 0;
        const limite = escalaRegistrada ? Math.min(6, window.escalaAtividade.minutosPlanejados(horarioPlanejado.turnos) / 60) : 6;
        const restam = Math.max(0, limite - horas);
        if (escalaRegistrada) {
            linha.append(dia ? ' - ' + formatarHoras(horas) + 'h registradas.' : ' - nenhuma atividade ainda.');
            linha.append(diaDisponivel ? ' Horário previsto: ' + textoHorario(horarioPlanejado) + '.' : ' Dia fora da escala ou do período do estágio.');
        } else if (domingo) {
            linha.append(' — domingo: não dá para registrar horas.');
        } else if (!dia) {
            linha.append(' — nenhuma atividade ainda. Você pode registrar até 6h.');
        } else if (restam === 0) {
            linha.append(` — ${formatarHoras(horas)}h registradas. O limite de 6h do dia foi atingido.`);
        } else {
            linha.append(` — ${formatarHoras(horas)}h registradas, restam ${formatarHoras(restam)}h.`);
        }
        if (!escalaRegistrada && horarioPlanejado) {
            linha.append(` Horário planejado: ${textoHorario(horarioPlanejado)}.`);
        } else if (!escalaRegistrada && !domingo && Object.keys(horariosTrabalho).length > 0) {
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

        if (modo === 'ver' && podeRegistrar && diaDisponivel && restam > 0) {
            const link = document.createElement('a');
            link.href = urlNovaAtividade(selecionado);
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

        const indisponivel = selecionado && escalaRegistrada
            && !window.escalaAtividade.turnosNaData(escalaRegistrada, selecionado).length;
        for (const botao of botoesNova) {
            if (indisponivel) {
                botao.removeAttribute('href');
                botao.setAttribute('aria-disabled', 'true');
            } else {
                botao.href = urlNovaAtividade(selecionado);
                botao.removeAttribute('aria-disabled');
            }
        }
    }

    function atualizarListaDeDias() {
        const dias = [...diasMarcados].sort();
        campoLista.value = JSON.stringify(dias);
        resumoSelecao.hidden = false;
        resumoSelecao.textContent = dias.length
            ? (dias.length === 1 ? 'Dia selecionado: ' : dias.length + ' dias selecionados: ')
                + dias.map(dia => dia.split('-').reverse().join('/')).join(', ')
            : 'Nenhum dia selecionado.';
    }

    function selecionarVarios(dia, alternar) {
        if (alternar && diasMarcados.has(dia)) diasMarcados.delete(dia);
        else diasMarcados.add(dia);
        selecionado = diasMarcados.has(dia) ? dia : ([...diasMarcados].at(-1) || '');
        campoData.value = selecionado;
        atualizarListaDeDias();
        for (const botao of grade.querySelectorAll('[data-cal-dia]')) {
            const marcado = diasMarcados.has(botao.dataset.calDia);
            botao.classList.toggle('selecionado', marcado);
            botao.setAttribute('aria-pressed', String(marcado));
        }
        campoData.dispatchEvent(new Event('diasatividade', { bubbles: true }));
        atualizarPainel();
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
            const horarioPlanejado = turnoPlanejado(chave, data);
            const diaDisponivel = escalaRegistrada ? Boolean(horarioPlanejado.turnos.length) : !domingo;
            const temHorario = escalaRegistrada ? diaDisponivel : Boolean(horarioPlanejado);

            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = 'cal-dia';
            if (!diaDisponivel) botao.classList.add('fim-semana');
            if (temHorario) botao.classList.add('dia-planejado');
            if (chave === hoje) botao.classList.add('hoje');
            const marcado = diasMarcados ? diasMarcados.has(chave) : chave === selecionado;
            if (marcado) botao.classList.add('selecionado');
            if (diasMarcados) botao.dataset.calDia = chave;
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
            const escala = temHorario ? `, horário planejado ${textoHorario(horarioPlanejado)}` : '';
            botao.title = temHorario ? `Horário planejado: ${textoHorario(horarioPlanejado)}` : '';
            botao.setAttribute('aria-label', `${longa}${dia ? `, ${formatarHoras(dia.horas)} horas registradas` : ''}${escala}${!diaDisponivel ? ', indisponível para registro' : ''}`);
            botao.setAttribute('aria-pressed', String(marcado));

            if (!diaDisponivel && modo === 'selecionar') {
                botao.disabled = true;
            } else {
                botao.addEventListener('click', () => {
                    if (diasMarcados) selecionarVarios(chave, true);
                    else selecionar(modo === 'ver' && chave === selecionado ? '' : chave);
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
            if (diasMarcados) {
                if (!campoData.value) {
                    campoData.value = selecionado;
                    campoData.dispatchEvent(new Event('diasatividade', { bubbles: true }));
                } else if (window.escalaAtividade.turnosNaData(escalaRegistrada, campoData.value).length) {
                    const nova = dataDe(campoData.value);
                    visivel = { ano: nova.getFullYear(), mes: nova.getMonth() };
                    selecionarVarios(campoData.value, false);
                    desenhar();
                }
                return;
            }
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

    if (diasMarcados) atualizarListaDeDias();
    desenhar();
    atualizarPainel();
    filtrarTabela();
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-calendario]').forEach(iniciarCalendario);
});
