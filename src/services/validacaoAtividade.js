// Regras de uma atividade registrada pelo estudante: data, horário e limite diário.
const atividadesModel = require('../models/atividades');
const { dataIsoValida } = require('../utils/datas');

const { minutosHorario, fimNoMesmoDia } = require('../public/js/escala-atividade');

const mensagensBloqueio = {
    dia_fora_escala: 'Escolha um dia previsto na escala e dentro do período do estágio.',
    horario_fora_escala: 'Horário registrado fora do previsto em contrato.',
    sobreposicao: 'Este horário coincide com outra atividade registrada neste dia.',
    limite_diario: 'A soma das atividades deste dia ultrapassa as horas previstas na escala ou o limite de 6 horas.',
};

async function validarDadosAtividade(formData, aluno, ignorarAtividadeId = null) {
    const { data, hora_inicio, hora_fim } = formData;
    const descricaoNormalizada = String(formData.descricao || '').trim();
    if (!data || !hora_inicio || !hora_fim || !descricaoNormalizada) {
        return { erro: 'Preencha todos os campos da atividade.' };
    }

    if (descricaoNormalizada.length > 140) {
        return { erro: 'A descrição da atividade deve ter no máximo 140 caracteres.' };
    }

    const fimNormalizado = fimNoMesmoDia(hora_fim);
    const inicioMinutos = minutosHorario(hora_inicio);
    const fimMinutos = minutosHorario(fimNormalizado);
    if (!Number.isFinite(inicioMinutos) || !Number.isFinite(fimMinutos) || fimMinutos <= inicioMinutos) {
        return { erro: 'O horário final deve ser posterior ao horário inicial.' };
    }

    const horasCalculadas = Number(((fimMinutos - inicioMinutos) / 60).toFixed(2));
    if (horasCalculadas > 6) {
        return { erro: 'Cada atividade pode ter no máximo 6 horas.' };
    }

    if (!dataIsoValida(data)) {
        return { erro: 'Informe uma data válida.' };
    }

    const motivo = await atividadesModel.motivoBloqueio(aluno, data, hora_inicio, fimNormalizado, ignorarAtividadeId);
    if (motivo) return { erro: mensagensBloqueio[motivo] };

    return { erro: null, horas: horasCalculadas, descricao: descricaoNormalizada, horaFim: fimNormalizado };
}

module.exports = { validarDadosAtividade, mensagensBloqueio };
