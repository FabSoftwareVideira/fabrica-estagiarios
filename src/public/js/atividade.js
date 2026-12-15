// Registro de atividade: horário da escala, horas calculadas e descrição.
document.addEventListener('DOMContentLoaded', () => {
    const horaInicio = document.getElementById('hora_inicio');
    const horaFim = document.getElementById('hora_fim');
    const horasCalculadas = document.getElementById('horas');

    const jsonEscala = document.querySelector('[data-cal-escala]');
    const campoData = document.getElementById('data');
    if (horaInicio && horaFim && horasCalculadas && campoData && jsonEscala) {
        const { turnosNaData, minutosHorario, fimNoMesmoDia, fimNoCampo, cabeNoTurno, duracaoEmHoras } = window.escalaAtividade;
        const escala = JSON.parse(jsonEscala.textContent);
        const registradas = JSON.parse(document.querySelector('[data-cal-dados]').textContent || '[]');
        const faixa = document.querySelector('[data-turnos-atividade]');
        const form = document.querySelector('[data-nova-atividade]');
        const aviso = document.getElementById('horario-sugerido');
        const campoLista = document.getElementById('datas-atividade');
        const diasSelecionados = () => campoLista && !campoLista.disabled ? JSON.parse(campoLista.value) : [campoData.value];
        const rotuloDia = dia => dia.split('-').reverse().join('/');
        let automatico = form && ('horarioAutomatico' in form.dataset || (!horaInicio.value && !horaFim.value));

        function atualizarDuracao() {
            const turnos = turnosNaData(escala, campoData.value);
            campoData.setCustomValidity(campoData.value && !turnos.length ? 'Escolha um dia previsto na escala.' : '');
            horaInicio.disabled = horaFim.disabled = !turnos.length;
            horaFim.setCustomValidity('');
            horasCalculadas.value = '';
            faixa.textContent = turnos.length
                ? 'Turnos previstos: ' + turnos.map(turno => turno.inicio + '–' + turno.fim).join(' · ')
                : 'Selecione um dia disponível na escala da sua ficha de estágio.';
            if (!turnos.length || !horaInicio.value || !horaFim.value) return;
            const fimNormalizado = fimNoMesmoDia(horaFim.value);
            const dias = diasSelecionados();
            const diaInvalido = dias.find(dia => !cabeNoTurno(turnosNaData(escala, dia), horaInicio.value, fimNormalizado));
            if (diaInvalido) {
                const contexto = dias.length > 1 ? rotuloDia(diaInvalido) + ' — ' : '';
                horaFim.setCustomValidity(contexto + 'Horário registrado fora do previsto em contrato.');
                return;
            }
            const minutos = minutosHorario(fimNormalizado) - minutosHorario(horaInicio.value);
            horasCalculadas.value = duracaoEmHoras(minutos);
        }

        for (const campo of [horaInicio, horaFim]) {
            campo.addEventListener('input', () => {
                automatico = form && !horaInicio.value && !horaFim.value;
                if (aviso) aviso.hidden = true;
                atualizarDuracao();
            });
            campo.addEventListener('change', atualizarDuracao);
        }
        campoData.addEventListener('input', atualizarDuracao);
        function sugerirHorario() {
            if (automatico) {
                const dias = diasSelecionados();
                const turno = turnosNaData(escala, campoData.value).find(t => dias.every(dia =>
                    cabeNoTurno(turnosNaData(escala, dia), t.inicio, t.fim)
                    && !registradas.some(a => a.data === dia && (!a.inicio || !a.fim || (a.inicio < t.fim && a.fim > t.inicio)))));
                horaInicio.value = turno?.inicio || '';
                horaFim.value = fimNoCampo(turno?.fim || '');
                aviso.hidden = !turno;
            }
            atualizarDuracao();
        }
        campoData.addEventListener('change', campoLista ? atualizarDuracao : sugerirHorario);
        campoData.addEventListener('diasatividade', sugerirHorario);
        atualizarDuracao();
    }

    const descricaoAtividade = document.getElementById('descricao');
    const contadorDescricao = document.getElementById('descricao-contador');
    if (descricaoAtividade && contadorDescricao) {
        const atualizarContador = () => {
            contadorDescricao.textContent = `${descricaoAtividade.value.length}/140 caracteres`;
        };
        descricaoAtividade.addEventListener('input', atualizarContador);
        atualizarContador();

        document.querySelectorAll('[data-descricao]').forEach((botao) => botao.addEventListener('click', () => {
            descricaoAtividade.value = botao.dataset.descricao;
            atualizarContador();
            descricaoAtividade.focus();
        }));
    }
});
