// Agenda de bancas em grupos de tempo (hoje, próximos 7 dias, depois e
// anteriores) e as bancas do orientador que já ocorreram e ainda esperam a ata.
// As datas são as de Brasília, em 'YYYY-MM-DD' (src/models/bancas.js).
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const UM_DIA = 24 * 60 * 60 * 1000;

const paraDia = (iso) => {
    const [ano, mes, dia] = String(iso).slice(0, 10).split('-').map(Number);
    return Date.UTC(ano, mes - 1, dia);
};

function diaDaSemana(iso) {
    return DIAS_SEMANA[new Date(paraDia(iso)).getUTCDay()];
}

const GRUPOS = [
    { chave: 'hoje', titulo: 'Hoje' },
    { chave: 'semana', titulo: 'Próximos 7 dias' },
    { chave: 'depois', titulo: 'Mais adiante' },
    { chave: 'anteriores', titulo: 'Anteriores' },
];

function grupoDe(banca, hoje) {
    const dias = Math.round((paraDia(banca.data) - paraDia(hoje)) / UM_DIA);
    if (dias < 0) return 'anteriores';
    if (dias === 0) return 'hoje';
    if (dias <= 7) return 'semana';
    return 'depois';
}

// Grupos não vazios, na ordem do tempo; as anteriores, da mais recente para a mais antiga.
function agruparAgenda(agenda, hoje) {
    const porGrupo = new Map(GRUPOS.map((g) => [g.chave, { ...g, bancas: [] }]));
    for (const b of agenda) porGrupo.get(grupoDe(b, hoje)).bancas.push({ ...b, diaSemana: diaDaSemana(b.data) });
    porGrupo.get('anteriores').bancas.reverse();
    return [...porGrupo.values()].filter((g) => g.bancas.length);
}

// Bancas do orientador cuja data já passou, sem cancelamento, com o estágio
// ainda sem a ata concluída: é a vez dele de registrar a ata.
function bancasSemAta(bancas, orientadorId, hoje) {
    return bancas
        .filter((b) => Number(b.orientador_id) === Number(orientadorId) && b.situacao !== 'cancelada'
            && !b.encerrado_em && paraDia(b.data) < paraDia(hoje))
        .map((b) => ({ ...b, diaSemana: diaDaSemana(b.data) }));
}

module.exports = { agruparAgenda, bancasSemAta, diaDaSemana };
