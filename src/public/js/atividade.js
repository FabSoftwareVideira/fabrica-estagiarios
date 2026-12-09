// Registro de atividade: horário da escala, horas calculadas e descrição.
document.addEventListener('DOMContentLoaded', () => {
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

        // ao trocar o dia, o horário da escala entra sozinho, sem mexer no que a pessoa digitou
        const form = document.querySelector('[data-nova-atividade]');
        const campoData = document.getElementById('data');
        if (form && campoData) {
            const escala = JSON.parse(document.querySelector('[data-cal-horarios]').textContent || '{}');
            const registradas = JSON.parse(document.querySelector('[data-cal-dados]').textContent || '[]');
            const aviso = document.getElementById('horario-sugerido');
            let automatico = 'horarioAutomatico' in form.dataset || (!horaInicio.value && !horaFim.value);

            [horaInicio, horaFim].forEach((campo) => campo.addEventListener('input', () => {
                automatico = !horaInicio.value && !horaFim.value;
                aviso.hidden = true;
            }));
            campoData.addEventListener('change', () => {
                if (!automatico || !campoData.value) return;
                const ocupado = registradas.some((atividade) => atividade.data === campoData.value);
                const planejado = ocupado ? null : escala[new Date(`${campoData.value}T12:00:00`).getDay()];
                horaInicio.value = planejado ? planejado.inicio : '';
                horaFim.value = planejado ? planejado.fim : '';
                aviso.hidden = !planejado;
                calcularHoras();
            });
        }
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
