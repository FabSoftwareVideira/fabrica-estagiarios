// Dados do calendário de atividades do estudante.
const { formatarHora, dataParaInput } = require('../utils/datas');

// atividades do aluno no formato usado pelo calendário (uma entrada por atividade)
function dadosCalendario(atividades) {
    return atividades.map((a) => ({
        data: dataParaInput(a.data),
        horas: Number(a.horas),
        status: a.status_validacao,
        inicio: formatarHora(a.hora_inicio),
        fim: formatarHora(a.hora_fim),
        descricao: a.descricao,
    }));
}

module.exports = { dadosCalendario };
