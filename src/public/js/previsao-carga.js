(() => {
    const DIA_MS = 24 * 60 * 60 * 1000;
    const HORA = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const TURNOS = [
        { chave: 'manha', rotulo: 'Matutino', faixa: 'Entrada das 06:00 às 11:59', limite: 360 },
        { chave: 'tarde', rotulo: 'Vespertino', faixa: 'Entrada das 12:00 às 17:59', limite: 720 },
        { chave: 'noite', rotulo: 'Noturno', faixa: 'Entrada das 18:00 às 23:59', limite: 1080 },
    ];
    const DIAS_FICHA = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo']
        .map((nome, i) => ({ id: (i + 1) % 7, nome }));
    const normalizarNome = nome => String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
    const formatarHoras = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

    function normalizarHora(valor) {
        const texto = String(valor || '').trim();
        if (/^\d{1,2}$/.test(texto)) return texto.padStart(2, '0') + ':00';
        if (/^\d{3,4}$/.test(texto)) {
            const quatro = texto.padStart(4, '0');
            return quatro.slice(0, 2) + ':' + quatro.slice(2);
        }
        if (/^\d{1,2}:\d{1,2}$/.test(texto)) return texto.split(':').map(p => p.padStart(2, '0')).join(':');
        return texto;
    }

    function dataUtc(valor) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return NaN;
        const data = new Date(`${valor}T00:00:00Z`);
        return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor
            ? data.getTime() : NaN;
    }

    function minutos(hora) {
        const [h, m] = hora.split(':').map(Number);
        return h * 60 + m;
    }

    function pascoaUtc(ano) {
        // Algoritmo gregoriano de Meeus/Jones/Butcher.
        const cicloLunar = ano % 19;
        const seculo = Math.floor(ano / 100);
        const anoNoSeculo = ano % 100;
        const correcaoSecular = Math.floor((seculo + 8) / 25);
        const epacta = (19 * cicloLunar + seculo - Math.floor(seculo / 4)
            - Math.floor((seculo - correcaoSecular + 1) / 3) + 15) % 30;
        const ajusteSemanal = (32 + 2 * (seculo % 4) + 2 * Math.floor(anoNoSeculo / 4)
            - epacta - anoNoSeculo % 4) % 7;
        const ajusteLunar = Math.floor((cicloLunar + 11 * epacta + 22 * ajusteSemanal) / 451);
        const dataBase = epacta + ajusteSemanal - 7 * ajusteLunar + 114;
        return Date.UTC(ano, Math.floor(dataBase / 31) - 1, dataBase % 31 + 1);
    }

    function feriadosDaFicha(ano) {
        // Mantém o calendário de Videira utilizado na ficha original.
        const fixos = [[1, 1], [3, 1], [4, 21], [5, 1], [9, 7], [10, 12],
            [11, 2], [11, 15], [11, 20], [12, 8], [12, 25]];
        const pascoa = pascoaUtc(ano);
        const agosto = new Date(Date.UTC(ano, 7, 11));
        const ateDomingo = (7 - agosto.getUTCDay()) % 7;
        return [
            ...fixos.map(([mes, dia]) => Date.UTC(ano, mes - 1, dia)),
            pascoa - 2 * DIA_MS, pascoa + 60 * DIA_MS,
            agosto.getTime() + ateDomingo * DIA_MS,
        ];
    }

    function turnosDoQuadro(quadro) {
        return Object.entries(quadro).flatMap(([dia, h]) => (h.turnos || [{
            turno: h.inicio >= '18:00' ? 'noite' : h.inicio >= '12:00' ? 'tarde' : 'manha', inicio: h.inicio, fim: h.fim,
        }]).map(t => ({ dia: Number(dia), turno: t.turno, entrada: t.inicio, saida: t.fim })));
    }

    function validarTurnos(turnos) {
        const quadro = {};
        for (const t of turnos) {
            const faixa = TURNOS.find(f => f.chave === t.turno);
            if (!faixa || !DIAS_FICHA.some(d => d.id === t.dia) || !HORA.test(t.entrada) || !(HORA.test(t.saida) || t.saida === '24:00') || t.saida <= t.entrada) {
                return { erro: 'Confira a entrada e a saída de cada turno marcado.' };
            }
            const horario = minutos(t.entrada);
            if (horario < faixa.limite || horario >= faixa.limite + 360) return { erro: faixa.rotulo + ': ' + faixa.faixa + '.' };
            (quadro[t.dia] ||= { turnos: [] }).turnos.push({ turno: t.turno, inicio: t.entrada, fim: t.saida });
        }
        for (const dia of Object.values(quadro)) {
            dia.turnos.sort((a, b) => a.inicio.localeCompare(b.inicio));
            if (dia.turnos.some((t, i) => i > 0 && t.inicio < dia.turnos[i - 1].fim)) return { erro: 'Os turnos de um mesmo dia não podem se sobrepor.' };
            dia.inicio = dia.turnos[0].inicio;
            dia.fim = dia.turnos.at(-1).fim;
        }
        return { quadro };
    }

    function avisoCargaObrigatoria(total, carga) {
        if (!(carga > 0)) return 'Informe a carga horária obrigatória.';
        const meta = carga * 60;
        if (total < meta) return 'Faltam ' + formatarHoras.format((meta - total) / 60) + ' h para completar a carga obrigatória.';
        if (total * 100 < meta * 118) return 'A previsão precisa incluir a margem de segurança de 18%. Ajuste os horários ou o período.';
        return '';
    }

    function indexarHorarios(horarios) {
        const minutosPorDia = new Map();
        for (const { dia, entrada, saida } of horarios) {
            if (!HORA.test(entrada) || !(HORA.test(saida) || saida === '24:00') || saida <= entrada) {
                return { erro: 'Confira a entrada e a saída dos dias selecionados.' };
            }
            const duracao = (minutosPorDia.get(dia) || 0) + minutos(saida) - minutos(entrada);
            if (duracao > 360) return { erro: 'O quadro atual permite até 6 horas por dia.' };
            minutosPorDia.set(dia, duracao);
        }
        if (!minutosPorDia.size) return { erro: 'Selecione ao menos um dia no quadro de horários.' };
        const minutosNaSemana = [...minutosPorDia.values()].reduce((total, valor) => total + valor, 0);
        if (minutosNaSemana > 1800) return { erro: 'O quadro atual permite até 30 horas por semana.' };
        return { minutosPorDia };
    }

    function calcularPrevisao(inicio, fim, horarios, diferenciado) {
        const primeiroDia = dataUtc(inicio);
        const ultimoDia = dataUtc(fim);
        if (!Number.isFinite(primeiroDia) || !Number.isFinite(ultimoDia) || primeiroDia > ultimoDia) {
            return { erro: 'Informe datas válidas, com o fim igual ou posterior ao início.' };
        }
        if (ultimoDia - primeiroDia > 365 * DIA_MS) {
            return { erro: 'Simule um período de até 365 dias entre o início e o fim.' };
        }

        const principal = indexarHorarios(horarios);
        if (principal.erro) return principal;
        let primeiroDiaDiferenciado, ultimoDiaDiferenciado, alternativa;
        if (diferenciado) {
            primeiroDiaDiferenciado = dataUtc(diferenciado.inicio);
            ultimoDiaDiferenciado = dataUtc(diferenciado.fim);
            if (!Number.isFinite(primeiroDiaDiferenciado) || !Number.isFinite(ultimoDiaDiferenciado)) {
                return { erro: 'Informe datas válidas de início e fim do quadro secundário.' };
            }
            if (primeiroDiaDiferenciado < primeiroDia || ultimoDiaDiferenciado > ultimoDia || ultimoDiaDiferenciado < primeiroDiaDiferenciado) {
                return { erro: 'O período do quadro secundário deve estar dentro do período do estágio.' };
            }
            const escala = validarTurnos(diferenciado.turnos);
            if (escala.erro) return { erro: 'Quadro secundário: ' + escala.erro };
            alternativa = indexarHorarios(diferenciado.turnos);
            if (alternativa.erro) return { erro: 'Quadro secundário: ' + alternativa.erro };
        }

        const feriados = new Set();
        const ultimoAno = new Date(ultimoDia).getUTCFullYear();
        for (let ano = new Date(primeiroDia).getUTCFullYear(); ano <= ultimoAno; ano++) {
            for (const feriado of feriadosDaFicha(ano)) feriados.add(feriado);
        }

        let totalMinutos = 0;
        let diasEstagio = 0;
        let feriadosDescontados = 0;
        for (let data = primeiroDia; data <= ultimoDia; data += DIA_MS) {
            const horario = alternativa && data >= primeiroDiaDiferenciado && data <= ultimoDiaDiferenciado ? alternativa : principal;
            const duracao = horario.minutosPorDia.get(new Date(data).getUTCDay());
            if (!duracao) continue;
            if (feriados.has(data)) {
                feriadosDescontados++;
                continue;
            }
            diasEstagio++;
            totalMinutos += duracao;
        }
        return { totalMinutos, diasEstagio, feriadosDescontados };
    }

    if (typeof module === 'object') {
        module.exports = { calcularPrevisao, validarTurnos, TURNOS, DIAS_FICHA, normalizarNome, turnosDoQuadro, avisoCargaObrigatoria, normalizarHora };
        return;
    }

    const painel = document.querySelector('[data-previsao-carga]');
    if (!painel) return;
    const form = painel.closest('form');
    const inicio = painel.querySelector('#previsao-inicio');
    const fim = painel.querySelector('#previsao-fim');
    const resultado = painel.querySelector('[data-previsao-resultado]');
    const carga = form.elements.namedItem('carga_horaria');

    const quadro = form.querySelector('[data-ficha-turnos="principal"]');
    const opcaoDiferenciada = form.querySelector('[data-horario-diferenciado]');
    const blocoDiferenciado = form.querySelector('[data-periodo-diferenciado]');
    const quadroDiferenciado = blocoDiferenciado?.querySelector('[data-ficha-turnos]');
    const inicioDiferenciado = form.elements.namedItem('horario_alt_inicio');
    const fimDiferenciado = form.elements.namedItem('horario_alt_fim');
    function apresentar(mensagem, erro = '') {
        resultado.textContent = mensagem;
        resultado.dataset.erroPrevisao = quadro ? erro : '';
    }

    function lerQuadro(elemento) {
        const horarios = [];
        let semanal = 0;
        for (const turno of elemento.querySelectorAll('[data-ficha-turno]')) {
            const ativo = turno.querySelector('[data-turno-marcar]').checked;
            const entrada = turno.querySelector('[data-turno-entrada]');
            const saida = turno.querySelector('[data-turno-saida]');
            for (const campo of [entrada, saida]) {
                campo.disabled = !ativo;
                campo.required = ativo;
            }
            const horasValidas = ativo && HORA.test(entrada.value)
                && (HORA.test(saida.value) || saida.value === '24:00') && saida.value > entrada.value;
            const duracao = horasValidas ? minutos(saida.value) - minutos(entrada.value) : 0;
            turno.querySelector('[data-turno-duracao]').textContent = duracao ? formatarHoras.format(duracao / 60) + ' h' : '-';
            semanal += duracao;
            if (ativo) horarios.push({
                dia: Number(turno.dataset.dia), turno: turno.dataset.turno, entrada: entrada.value, saida: saida.value,
            });
        }
        elemento.querySelector('[data-horas-semanais]').textContent = formatarHoras.format(semanal / 60) + ' h';
        return horarios;
    }

    function atualizar() {
        const ativo = Boolean(opcaoDiferenciada?.checked);
        if (blocoDiferenciado) {
            blocoDiferenciado.disabled = !ativo;
            blocoDiferenciado.hidden = !ativo;
            inicioDiferenciado.min = fimDiferenciado.min = inicio.value;
            inicioDiferenciado.max = fimDiferenciado.max = fim.value;
        }
        const principal = quadro && lerQuadro(quadro);
        const diferenciado = ativo ? {
            inicio: inicioDiferenciado.value, fim: fimDiferenciado.value, turnos: lerQuadro(quadroDiferenciado),
        } : null;
        const tipo = form.querySelector('[name="tipo_estagio"]:checked');
        const automatica = inicio.name === 'previsao_inicio' && tipo?.value === 'nao_obrigatorio';
        if (automatica) carga.value = '';
        const inicioRetroativo = inicio.min && inicio.value && inicio.value < inicio.min;
        const avisoInicio = 'A data de início não pode ser anterior a hoje.';
        inicio.setCustomValidity(inicioRetroativo ? avisoInicio : '');
        if (inicioRetroativo) {
            apresentar(avisoInicio, avisoInicio);
            return;
        }
        if (!inicio.value || !fim.value) {
            const aviso = 'Informe o início e o fim previstos para calcular a carga.';
            apresentar(aviso, aviso);
            return;
        }
        const horarios = principal || Array.from(form.querySelectorAll('[name="dias_trabalho"]:checked'), (campo) => ({
            dia: Number(campo.value),
            entrada: form.elements.namedItem(`horario_inicio_${campo.value}`).value,
            saida: form.elements.namedItem(`horario_fim_${campo.value}`).value,
        }));
        const erroTurnos = quadro && validarTurnos(horarios).erro;
        const previsao = erroTurnos ? { erro: erroTurnos } : calcularPrevisao(inicio.value, fim.value, horarios, diferenciado);
        if (previsao.erro) {
            apresentar(previsao.erro, previsao.erro);
            return;
        }
        const { totalMinutos, diasEstagio, feriadosDescontados } = previsao;
        if (automatica && totalMinutos > 0) carga.value = String(Math.ceil(totalMinutos / 60));
        const metaMinutos = automatica ? 0 : Number(carga.value) * 60;
        const diferenca = totalMinutos - metaMinutos;
        const comparacao = metaMinutos > 0 && diferenca !== 0
            ? (diferenca < 0 ? ' Faltam ' : ' Excedente de ') + `${formatarHoras.format(Math.abs(diferenca) / 60)} h em relação à carga informada.`
            : '';
        const aviso = !totalMinutos ? 'O período informado não tem horas previstas.'
            : tipo?.value === 'obrigatorio' ? avisoCargaObrigatoria(totalMinutos, Number(carga.value)) : '';
        apresentar('Previsão de ' + formatarHoras.format(totalMinutos / 60) + ' h em ' + diasEstagio + ' dia(s), com '
            + feriadosDescontados + ' feriado(s) descontado(s).' + (aviso ? ' ' + aviso : comparacao), aviso);
    }

    for (const tabela of [quadro, quadroDiferenciado].filter(Boolean)) {
        tabela.addEventListener('change', ({ target }) => {
            if (!target.matches('[data-dia-marcar]')) return;
            const dia = target.closest('[data-ficha-dia]');
            dia.querySelector('[data-dia-turnos]').hidden = !target.checked;
            if (!target.checked) {
                for (const turno of dia.querySelectorAll('[data-turno-marcar]')) turno.checked = false;
            }
        });
        const camposHora = '[data-turno-entrada], [data-turno-saida]';
        const completar = ({ target }) => {
            if (target.matches(camposHora)) {
                target.value = normalizarHora(target.value);
                atualizar();
            }
        };
        tabela.addEventListener('focusout', completar);
        tabela.addEventListener('keydown', evento => {
            if (evento.key === 'Enter') completar(evento);
        });
        tabela.addEventListener('input', evento => {
            if (/^\d{4}$/.test(evento.target.value || '')) completar(evento);
        });
    }
    form.addEventListener('input', atualizar);
    form.addEventListener('change', atualizar);
    painel.hidden = false;
    atualizar();
})();
