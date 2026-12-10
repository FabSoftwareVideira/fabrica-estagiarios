// O que cada estudante espera do professor no painel "Estagiários": as
// pendências dele (o que só ele pode fazer agora), o que aguarda outras
// pessoas e quem está sem registrar atividades. As situações vêm de
// src/models/pendenciasProfessor.js; as etapas, de etapasDoEstagio, as mesmas
// da tela do estudante, para o painel não discordar dela.
const { etapasDoEstagio } = require('./etapasEstagio');

const DIAS_PARADO = 15; // sem registrar atividades: destaque "parado"
const DIAS_ATENCAO = 7; // pendência com o professor há mais tempo que isso fica em amarelo
const DIAS_ATRASO = 15; // e em vermelho a partir daqui

const UM_DIA = 24 * 60 * 60 * 1000;

function diasDesde(data, hoje) {
    if (!data) return null;
    const inicio = new Date(data);
    if (Number.isNaN(inicio.getTime())) return null;
    const dia = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.max(0, Math.round((dia(hoje) - dia(inicio)) / UM_DIA));
}

// a data (dia) já chegou: hoje ou antes
function jaChegou(data, hoje) {
    if (!data) return false;
    const d = new Date(data);
    if (Number.isNaN(d.getTime())) return false;
    const dia = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
    return dia(d) <= dia(hoje);
}

function rotuloDias(dias) {
    if (dias == null) return '';
    if (dias === 0) return 'hoje';
    if (dias === 1) return 'há 1 dia';
    return `há ${dias} dias`;
}

function urgencia(dias) {
    if (dias == null) return 'normal';
    if (dias >= DIAS_ATRASO) return 'atraso';
    if (dias >= DIAS_ATENCAO) return 'atencao';
    return 'normal';
}

const horasTexto = (h) => String(Number(h)).replace('.', ',');

// Pendências do professor com um estudante, na ordem em que o estágio avança.
function pendenciasDoEstudante(e, professorId, hoje) {
    const lista = [];
    const ehOrientador = Number(e.orientador_id) === Number(professorId);
    const ehSupervisor = Number(e.supervisor_id) === Number(professorId);
    const encerrado = Boolean(e.encerrado_em);
    const horasCumpridas = e.status === 'concluido' && !encerrado;
    const base = `/professor/aluno/${e.usuario_id}`;
    const bancaAtiva = e.banca_situacao && e.banca_situacao !== 'cancelada';
    const bancaRealizada = e.banca_situacao === 'realizada';
    const bancaJaPassou = Boolean(bancaAtiva && jaChegou(e.banca_data, hoje));
    const nova = (tipo, titulo, desde, href, acao) => lista.push({ tipo, titulo, desde, href, acao });

    if (ehSupervisor && !encerrado && Number(e.horas_pendentes) > 0) {
        nova('validar', `Validar ${horasTexto(e.horas_pendentes)}h de atividades`, e.pendente_desde, `${base}?aba=atividades`, 'Validar');
    }
    if (ehSupervisor && horasCumpridas && !e.tem_fac) {
        nova('fac', 'Preencher a FAC', e.horas_cumpridas_em, `${base}/fac`, 'Preencher');
    }
    if (!ehOrientador) return lista;

    if (!encerrado && e.relatorio_situacao === 'enviado') {
        nova('relatorio', 'Avaliar o relatório', e.relatorio_enviado_em, `${base}/relatorio`, 'Avaliar');
    }
    if (horasCumpridas && !e.tem_fapo) {
        nova('fapo', 'Preencher a FAPO', e.horas_cumpridas_em, `${base}/fapo`, 'Preencher');
    }
    if (horasCumpridas && e.relatorio_situacao === 'aprovado' && !bancaAtiva) {
        nova('banca', 'Agendar a banca', e.relatorio_avaliado_em, `${base}/banca`, 'Agendar');
    }
    if (horasCumpridas && (bancaRealizada || bancaJaPassou)) {
        nova('ata', e.tem_fare ? 'Concluir a ata da banca' : 'Preencher a ata da banca', e.banca_data, `${base}/fare`, 'Abrir ata');
    }
    if (encerrado && !e.ata_sipac_em && !e.ata_publicada_em) {
        nova('sipac', 'Publicar a ata no SIPAC', e.encerrado_em, `${base}#ata-sipac`, 'Ver passo a passo');
    }
    return lista;
}

// O que, com os orientandos, depende de outra pessoa.
const AGUARDANDO = [
    { tipo: 'horas', rotulo: 'Horas aguardando validação do supervisor' },
    { tipo: 'fac', rotulo: 'FAC com o supervisor' },
    { tipo: 'faa', rotulo: 'FAA com o estudante' },
    { tipo: 'relatorio', rotulo: 'Relatório com o estudante' },
    { tipo: 'sipac', rotulo: 'Ata no SIPAC com o setor de estágios' },
];

function aguardandoOutros(e, professorId) {
    if (Number(e.orientador_id) !== Number(professorId)) return [];
    const supervisorOutro = Number(e.supervisor_id) !== Number(professorId);
    const encerrado = Boolean(e.encerrado_em);
    const horasCumpridas = e.status === 'concluido' && !encerrado;
    const tipos = [];
    if (supervisorOutro && !encerrado && Number(e.horas_pendentes) > 0) tipos.push('horas');
    if (supervisorOutro && horasCumpridas && !e.tem_fac) tipos.push('fac');
    if (horasCumpridas && !e.tem_faa) tipos.push('faa');
    if (horasCumpridas && !['enviado', 'aprovado'].includes(e.relatorio_situacao)) tipos.push('relatorio');
    if (encerrado && e.ata_publicada_em && !e.ata_sipac_em) tipos.push('sipac');
    return tipos;
}

// Etapas no formato de etapasDoEstagio, a partir da linha da consulta.
// externo: o supervisor externo vê só as etapas que lhe cabem.
function etapasDe(e, externo) {
    return etapasDoEstagio({
        aluno: e,
        encerrado: Boolean(e.encerrado_em),
        horasRealizadas: Number(e.horas_realizadas),
        cargaHoraria: e.carga_horaria,
        fac: e.tem_fac ? {} : null,
        faa: e.tem_faa ? {} : null,
        fapo: e.tem_fapo ? {} : null,
        fare: e.tem_fare ? {} : null,
        banca: e.banca_situacao ? { situacao: e.banca_situacao, data: e.banca_data, hora_inicio: e.banca_hora } : null,
        relatorio: e.relatorio_situacao ? { situacao: e.relatorio_situacao } : null,
        mostrarNotas: false,
        externo,
    });
}

// estudantes: linhas de listarSituacoes; solicitacoes: estágios enviados por
// estudantes que escolheram o professor como orientador (listarSolicitacoes).
function montarPainel({ estudantes, solicitacoes = [], professorId, hoje = new Date(), externo = false }) {
    const minhas = [];
    const aguardando = new Map(AGUARDANDO.map((g) => [g.tipo, { ...g, estudantes: [] }]));
    const porAluno = new Map();
    const parados = [];

    for (const s of solicitacoes) {
        minhas.push({
            tipo: 'aprovar', titulo: 'Aprovar o estágio', alunoId: s.aluno_id, nome: s.estagiario,
            detalhe: s.concedente || null, desde: s.enviado_em,
            href: `/professor/estagios/novo?rascunho=${s.id}`, acao: 'Revisar',
        });
    }

    for (const e of estudantes) {
        const doEstudante = pendenciasDoEstudante(e, professorId, hoje)
            .map((p) => ({ ...p, alunoId: e.usuario_id, nome: e.nome }));
        minhas.push(...doEstudante);
        for (const tipo of aguardandoOutros(e, professorId)) {
            aguardando.get(tipo).estudantes.push({ id: e.usuario_id, nome: e.nome });
        }

        const diasSemRegistro = e.status === 'em_andamento' ? diasDesde(e.relatorio_atualizado_em, hoje) : null;
        const parado = diasSemRegistro != null && diasSemRegistro > DIAS_PARADO;
        if (parado) parados.push(e.usuario_id);

        const etapas = etapasDe(e, externo);
        // encerrado: o que ficou para trás (ex.: relatório entregue fora do sistema)
        // não é mais etapa atual; só falta, se faltar, o registro da ata no SIPAC
        const atual = e.encerrado_em
            ? etapas.find((et) => et.chave === 'sipac' && !et.feito) || null
            : etapas.find((et) => !et.feito) || null;
        porAluno.set(Number(e.usuario_id), {
            etapas: etapas.map(({ chave, titulo, feito }) => ({ chave, titulo, feito, atual: atual && atual.chave === chave })),
            atual: atual ? { titulo: atual.titulo, quem: atual.quem, detalhe: atual.detalhe } : null,
            minha: doEstudante[0] || null,
            diasSemRegistro,
            parado,
        });
    }

    for (const p of minhas) {
        p.dias = diasDesde(p.desde, hoje);
        p.rotuloDias = rotuloDias(p.dias);
        p.urgencia = urgencia(p.dias);
    }
    // mais antigas primeiro: o que espera há mais tempo
    minhas.sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));

    return {
        minhas,
        aguardando: [...aguardando.values()].filter((g) => g.estudantes.length),
        porAluno,
        parados,
        diasParado: DIAS_PARADO,
        contagem: {
            pendencias: minhas.length,
            emAndamento: estudantes.filter((e) => e.status === 'em_andamento').length,
            parados: parados.length,
            faseFinal: estudantes.filter((e) => e.status === 'concluido').length,
            // horas que só o professor, como supervisor, pode validar
            horasAValidar: estudantes
                .filter((e) => Number(e.supervisor_id) === Number(professorId) && !e.encerrado_em)
                .reduce((soma, e) => soma + Number(e.horas_pendentes || 0), 0),
        },
    };
}

module.exports = { montarPainel, diasDesde, rotuloDias, jaChegou, DIAS_PARADO };
