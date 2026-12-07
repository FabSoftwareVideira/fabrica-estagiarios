// Formulários em etapas.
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

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-wizard]').forEach(iniciarWizard);
});
