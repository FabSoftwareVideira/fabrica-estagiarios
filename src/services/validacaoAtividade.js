// Regras de uma atividade registrada pelo estudante: data, horário e limite diário.
const atividadesModel = require('../models/atividades');
const { dataIsoValida } = require('../utils/datas');

async function validarDadosAtividade(formData, alunoId, ignorarAtividadeId = null) {
    const { data, hora_inicio, hora_fim } = formData;
    const descricaoNormalizada = String(formData.descricao || '').trim();
    if (!data || !hora_inicio || !hora_fim || !descricaoNormalizada) {
        return { erro: 'Preencha todos os campos da atividade.' };
    }

    if (descricaoNormalizada.length > 140) {
        return { erro: 'A descrição da atividade deve ter no máximo 140 caracteres.' };
    }

    const minutosDoDia = (horario) => {
        const correspondencia = /^(\d{2}):(\d{2})$/.exec(String(horario));
        if (!correspondencia) return null;
        const hora = Number(correspondencia[1]);
        const minuto = Number(correspondencia[2]);
        if (hora > 23 || minuto > 59) return null;
        return hora * 60 + minuto;
    };

    const inicioMinutos = minutosDoDia(hora_inicio);
    const fimMinutos = minutosDoDia(hora_fim);
    if (inicioMinutos === null || fimMinutos === null || fimMinutos <= inicioMinutos) {
        return { erro: 'O horário final deve ser posterior ao horário inicial.' };
    }

    const horasCalculadas = Number(((fimMinutos - inicioMinutos) / 60).toFixed(2));
    if (horasCalculadas > 6) {
        return { erro: 'Cada atividade pode ter no máximo 6 horas.' };
    }

    if (!dataIsoValida(data)) {
        return { erro: 'Informe uma data válida.' };
    }

    // Atividades podem ser registradas em qualquer dia, exceto domingo.
    const diaSemana = new Date(data + 'T12:00:00').getDay();
    if (diaSemana === 0) {
        return { erro: 'Não é possível registrar atividades aos domingos.' };
    }

    // limite de 6 horas registradas por dia, somando as atividades já existentes
    const totalDia = await atividadesModel.somarHorasDoDia(alunoId, data, ignorarAtividadeId);
    if (totalDia + horasCalculadas > 6) {
        const disponivel = Math.max(0, 6 - totalDia);
        const mensagem =
            'Limite de 6 horas por dia. ' +
            (disponivel > 0
                ? `Você já registrou ${totalDia}h nesta data; restam ${disponivel}h disponíveis.`
                : `Você já registrou o máximo de 6h nesta data.`);
        return { erro: mensagem };
    }

    return { erro: null, horas: horasCalculadas, descricao: descricaoNormalizada };
}

module.exports = { validarDadosAtividade };
