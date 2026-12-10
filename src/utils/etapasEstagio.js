// Etapas do estágio, do cadastro à ata no SIPAC: o que foi feito, quem é o
// responsável e um detalhe curto. Usadas na tela do estudante da área do
// professor (partials/etapas_estagio.ejs, que acrescenta os links de cada
// etapa) e no servidor MCP (src/mcp/ferramentas.js). A etapa atual é a
// primeira que falta.
const { formatarDataBr } = require('./datas');

const nota = (n) => Number(n).toFixed(1).replace('.', ',');

const DETALHE_RELATORIO = {
    rascunho: 'Estudante preenchendo', enviado: 'Aguardando o orientador',
    aprovado: 'Aprovado pelo orientador', devolvido: 'Devolvido para ajustes',
};

// externo: supervisor externo, que vê só as etapas que lhe cabem.
// mostrarNotas: as médias da FAC e da FAPO aparecem só para a equipe.
function etapasDoEstagio({ aluno, encerrado, horasRealizadas, cargaHoraria, fac, faa, fapo, fare, banca, relatorio, externo = false, mostrarNotas = true }) {
    const aprovado = aluno.status !== 'lista_espera' || encerrado;
    const horasCumpridas = aluno.status === 'concluido' || encerrado;
    const bancaAtiva = banca && banca.situacao !== 'cancelada' ? banca : null;
    const bancaRealizada = (bancaAtiva && bancaAtiva.situacao === 'realizada') || encerrado;
    const depoisDasHoras = 'Depois das horas cumpridas';

    const etapas = [
        {
            chave: 'cadastro', titulo: 'Cadastro aprovado', quem: 'Setor de estágios', feito: aprovado,
            detalhe: aprovado ? 'Estágio definido' : 'Aguardando aprovação',
        },
        {
            chave: 'horas', titulo: 'Horas de estágio', quem: 'Estudante e supervisor', feito: horasCumpridas,
            detalhe: `${horasRealizadas}h de ${cargaHoraria}h validadas`,
        },
        {
            chave: 'fac', titulo: 'FAC', quem: 'Supervisor', feito: Boolean(fac),
            detalhe: fac ? (mostrarNotas ? `Média ${nota(fac.nota)}` : 'Preenchida pelo supervisor')
                : (horasCumpridas ? 'Aguardando o supervisor' : depoisDasHoras),
        },
    ];
    if (externo) {
        etapas.push({
            chave: 'encerrado', titulo: 'Estágio encerrado', quem: 'Orientador', feito: encerrado,
            detalhe: encerrado ? `Em ${formatarDataBr(aluno.encerrado_em)}` : 'Depois da avaliação final',
        });
        return etapas;
    }
    etapas.push(
        {
            chave: 'faa', titulo: 'FAA', quem: 'Estudante', feito: Boolean(faa),
            detalhe: faa ? 'Autoavaliação preenchida' : (horasCumpridas ? 'Aguardando o estudante' : depoisDasHoras),
        },
        {
            chave: 'relatorio', titulo: 'Relatório', quem: 'Estudante e orientador',
            feito: Boolean(relatorio && relatorio.situacao === 'aprovado'),
            detalhe: !relatorio ? (horasCumpridas ? (encerrado ? 'Não enviado pelo sistema' : 'Aguardando o estudante') : depoisDasHoras)
                : DETALHE_RELATORIO[relatorio.situacao],
        },
        {
            chave: 'fapo', titulo: 'FAPO', quem: 'Orientador', feito: Boolean(fapo),
            detalhe: fapo ? (mostrarNotas ? `Nota ${nota(fapo.nota)}` : 'Preenchida pelo orientador')
                : (horasCumpridas ? 'Aguardando o orientador' : depoisDasHoras),
        },
        {
            chave: 'banca', titulo: 'Banca', quem: 'Orientador', feito: bancaRealizada,
            detalhe: bancaRealizada ? (bancaAtiva ? `Realizada em ${formatarDataBr(bancaAtiva.data)}` : 'Realizada')
                : (bancaAtiva ? `Marcada para ${formatarDataBr(bancaAtiva.data)} às ${bancaAtiva.hora_inicio}`
                    : (!horasCumpridas ? depoisDasHoras
                        : (relatorio && relatorio.situacao === 'aprovado' ? 'Não agendada' : 'Depois do relatório aprovado'))),
        },
        {
            chave: 'ata', titulo: 'Ata da banca', quem: 'Orientador', feito: Boolean(encerrado),
            detalhe: encerrado ? `Concluída em ${formatarDataBr(aluno.encerrado_em)}` : (fare ? 'Ata em rascunho' : 'Depois da banca'),
        },
        {
            chave: 'sipac', titulo: 'Ata no SIPAC', quem: 'Orientador e setor de estágios',
            feito: Boolean(encerrado && aluno.ata_sipac_em),
            detalhe: !encerrado ? 'Depois da ata concluída'
                : (aluno.ata_sipac_em ? `Recebida em ${formatarDataBr(aluno.ata_sipac_em)}`
                    : (aluno.ata_publicada_em ? `Publicada em ${formatarDataBr(aluno.ata_publicada_em)}; setor de estágios confere`
                        : 'Orientador publica a ata, com a banca como assinante')),
        },
    );
    return etapas;
}

module.exports = { etapasDoEstagio };
