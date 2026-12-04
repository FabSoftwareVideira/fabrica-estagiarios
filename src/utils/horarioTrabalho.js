const DIAS_TRABALHO = [
    { id: 1, nome: 'Segunda-feira' },
    { id: 2, nome: 'Terça-feira' },
    { id: 3, nome: 'Quarta-feira' },
    { id: 4, nome: 'Quinta-feira' },
    { id: 5, nome: 'Sexta-feira' },
    { id: 6, nome: 'Sábado' },
];

// Limites da Lei do Estágio para o ensino médio: 6 horas por dia e 30 por semana.
const LIMITE_DIA_MINUTOS = 6 * 60;
const LIMITE_SEMANA_MINUTOS = 30 * 60;

function validarHorarioTrabalho(diasSelecionados, corpo) {
    const dias = Array.isArray(diasSelecionados)
        ? diasSelecionados
        : (diasSelecionados ? [diasSelecionados] : []);
    const selecionados = [...new Set(dias)];

    if (selecionados.length === 0 || selecionados.some((dia) =>
        !/^[1-6]$/.test(String(dia)))) {
        return { erro: 'Selecione ao menos um dia de trabalho válido, de segunda a sábado.' };
    }

    const horarioTrabalho = {};
    let minutosSemana = 0;
    for (const dia of selecionados) {
        const inicio = corpo[`horario_inicio_${dia}`];
        const fim = corpo[`horario_fim_${dia}`];
        const formatoHorario = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

        if (typeof inicio !== 'string' || typeof fim !== 'string'
            || !formatoHorario.test(inicio) || !formatoHorario.test(fim)) {
            return { erro: 'Informe entrada e saída para cada dia selecionado.' };
        }

        const minutosInicio = Number(inicio.slice(0, 2)) * 60 + Number(inicio.slice(3));
        const minutosFim = Number(fim.slice(0, 2)) * 60 + Number(fim.slice(3));
        const duracaoMinutos = minutosFim - minutosInicio;
        if (duracaoMinutos <= 0) {
            return { erro: 'O horário de saída deve ser posterior ao de entrada.' };
        }
        if (duracaoMinutos > LIMITE_DIA_MINUTOS) {
            return { erro: 'A jornada planejada não pode ultrapassar 6 horas por dia.' };
        }

        minutosSemana += duracaoMinutos;
        horarioTrabalho[dia] = { inicio, fim };
    }

    if (minutosSemana > LIMITE_SEMANA_MINUTOS) {
        const horas = String(Math.round((minutosSemana / 60) * 10) / 10).replace('.', ',');
        return { erro: `A jornada planejada soma ${horas} horas na semana; o limite é de 30 horas semanais.` };
    }

    return { horarioTrabalho };
}

module.exports = { DIAS_TRABALHO, validarHorarioTrabalho, LIMITE_DIA_MINUTOS, LIMITE_SEMANA_MINUTOS };
