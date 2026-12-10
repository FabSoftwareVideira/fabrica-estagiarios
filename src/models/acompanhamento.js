// Visão do administrador: situação de cada estudante e de cada curso.
const { pool } = require('../config/database');
const { CURSOS } = require('../config/cursos');
const { estagioStatus } = require('../config/status');
const { formatarDataBr } = require('../utils/datas');
const { JOIN_DESLIGAMENTO, CAMPOS_DESLIGAMENTO } = require('./alunos');
// prazo para a apresentação à banca, contado do dia em que as horas foram cumpridas
const PRAZO_BANCA_DIAS = 60;

// Etapas na ordem em que o estágio acontece.
const ETAPAS_ACOMPANHAMENTO = [
    { chave: 'lista_espera', label: 'Lista de espera', classe: 'status-waiting' },
    { chave: 'em_andamento', label: 'Em andamento', classe: 'status-progress' },
    { chave: 'aguardando_banca', label: 'Aguardando banca', classe: 'status-banca' },
    // ata concluída no sistema, falta o setor registrar o recebimento pelo SIPAC
    { chave: 'aguardando_ata', label: 'Aguardando ata no SIPAC', classe: 'status-banca' },
    { chave: 'encerrado', label: 'Encerrado', classe: 'status-completed' },
    // exceção, fora do fluxo normal: voltou à lista de espera e o desligamento ainda pode ser cancelado
    { chave: 'desligado', label: 'Desligado', classe: 'status-desligado' },
];
const SEM_CURSO = 'Curso não informado';
const DIAS_SEM_REGISTRO = 5; // mesmo limite do lembrete de atividades

const cursoCurto = (curso) => curso
    ? curso.replace(/^Curso Técnico (de|em) /, '').replace(/ Integrado ao Ensino Médio$/, '')
    : SEM_CURSO;

// arquivados: true lista só os estágios arquivados (para desarquivar ou excluir).
async function listarEstudantes({ arquivados = false } = {}) {
    const { rows } = await pool.query(`
        SELECT a.usuario_id, u.nome, u.email, a.curso, a.status, a.arquivado, a.encerrado_em, a.ata_sipac_em, a.ata_publicada_em, a.ata_publicada_referencia, a.empresa,
               a.carga_horaria, a.orientador_id, a.supervisor_id,
               ori.nome AS orientador_nome, sup.nome AS supervisor_nome,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar), 0) AS horas_validadas,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'pendente' AND desligamento_id IS NULL), 0) AS horas_pendentes,
               (SELECT TO_CHAR(MAX(data), 'YYYY-MM-DD') FROM atividades WHERE aluno_id = a.usuario_id AND desligamento_id IS NULL) AS ultima_atividade,
               FLOOR(EXTRACT(EPOCH FROM (NOW() - a.relatorio_atualizado_em)) / 86400)::int AS dias_sem_registro,
               TO_CHAR(b.data, 'YYYY-MM-DD') AS banca_data,
               TO_CHAR((a.horas_cumpridas_em AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS horas_cumpridas_em,
               ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date
                   - (a.horas_cumpridas_em AT TIME ZONE 'America/Sao_Paulo')::date) AS dias_desde_termino,
               EXISTS (SELECT 1 FROM bancas br WHERE br.aluno_id = a.usuario_id AND br.situacao = 'realizada') AS banca_realizada,
               (SELECT rel.situacao FROM relatorios rel WHERE rel.aluno_id = a.usuario_id AND rel.versao_estagio = a.versao_estagio) AS relatorio_situacao,
               (SELECT r.id FROM estagios_rascunhos r WHERE r.aluno_id = a.usuario_id AND r.enviado_em IS NOT NULL AND a.status = 'lista_espera') AS solicitacao_id,
               (a.aviso_conclusao_manual_em AT TIME ZONE 'America/Sao_Paulo')::date
                   = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AS aviso_enviado_hoje,
               ${CAMPOS_DESLIGAMENTO}
        FROM alunos a
        JOIN usuarios u ON u.id = a.usuario_id
        LEFT JOIN usuarios ori ON ori.id = a.orientador_id
        LEFT JOIN usuarios sup ON sup.id = a.supervisor_id
        LEFT JOIN bancas b ON b.aluno_id = a.usuario_id AND b.situacao IN ('agendada', 'remarcada')
        ${JOIN_DESLIGAMENTO}
        WHERE a.arquivado = $1 AND u.ativo = true
        ORDER BY u.nome`, [arquivados]);
    return rows.map(detalhar);
}

// Acrescenta etapa, progresso e a lista de pendências que pedem ação de alguém.
function detalhar(linha) {
    const etapa = estagioStatus(linha);
    const carga = Number(linha.carga_horaria) || 0;
    const validadas = Number(linha.horas_validadas) || 0;
    const pendentes = Number(linha.horas_pendentes) || 0;
    const dias = Number(linha.dias_sem_registro) || 0;
    const pendencias = [];

    if (linha.solicitacao_id) pendencias.push('Estágio enviado pelo estudante: aguarda aprovação');
    else if (etapa.chave === 'lista_espera') pendencias.push('O estudante ainda não enviou o cadastro do estágio');
    if (etapa.chave === 'desligado') pendencias.push(`Desligado de ${linha.desligamento_empresa || 'empresa não informada'} em ${formatarDataBr(linha.desligado_em)}${linha.desligamento_motivo ? ` (${linha.desligamento_motivo})` : ''}: aguarda novo estágio`);
    if (!linha.curso) pendencias.push('Curso não informado');
    if (!['lista_espera', 'desligado'].includes(etapa.chave) && !linha.orientador_id) pendencias.push('Sem orientador');
    if (etapa.chave === 'em_andamento') {
        if (!linha.supervisor_id) pendencias.push('Sem supervisor');
        if (dias > DIAS_SEM_REGISTRO) pendencias.push(`Sem registrar há ${dias} dias`);
    }
    if (etapa.chave === 'aguardando_ata') {
        pendencias.push(linha.ata_publicada_em
            ? `Ata publicada no SIPAC (nº ${linha.ata_publicada_referencia}): conferir e registrar o recebimento`
            : 'O orientador ainda não publicou a ata no SIPAC');
    }
    if (pendentes > 0 && !['encerrado', 'aguardando_ata'].includes(etapa.chave)) pendencias.push(`${formatarHoras(pendentes)} aguardando validação`);
    if (etapa.chave === 'aguardando_banca' && !linha.banca_data) pendencias.push('Banca não agendada');
    if (etapa.chave === 'aguardando_banca' && linha.relatorio_situacao !== 'aprovado') {
        pendencias.push({ enviado: 'Relatório aguardando a avaliação do orientador', devolvido: 'Relatório devolvido para ajustes' }[linha.relatorio_situacao]
            || 'Relatório de estágio não enviado');
    }
    // prazo de 60 dias para apresentar à banca depois de cumprir as horas
    const diasDesdeTermino = linha.dias_desde_termino == null ? null : Number(linha.dias_desde_termino);
    let prazoBanca = null;
    if (etapa.chave === 'aguardando_banca' && !linha.banca_realizada && diasDesdeTermino !== null) {
        const restantes = PRAZO_BANCA_DIAS - diasDesdeTermino;
        prazoBanca = { dias: diasDesdeTermino, restantes, vencido: restantes < 0 };
        pendencias.push(restantes < 0
            ? `Terminou há ${diasDesdeTermino} dias sem apresentar à banca: prazo de ${PRAZO_BANCA_DIAS} dias vencido há ${-restantes} dias`
            : `Terminou há ${diasDesdeTermino} dias e ainda não apresentou à banca (faltam ${restantes} dias do prazo de ${PRAZO_BANCA_DIAS})`);
    }

    return {
        ...linha,
        etapa: etapa.chave,
        etapaLabel: etapa.label,
        etapaClasse: etapa.classe,
        cursoCurto: cursoCurto(linha.curso),
        carga,
        validadas,
        pendentes,
        percentual: carga > 0 ? Math.min(100, Math.round((validadas / carga) * 100)) : 0,
        prazoBanca,
        pendencias,
    };
}

function formatarHoras(valor) {
    return `${Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h`;
}

// Totais gerais e por curso. Os cursos cadastrados aparecem mesmo sem estudantes.
function resumir(estudantes) {
    const zerado = () => Object.fromEntries(ETAPAS_ACOMPANHAMENTO.map((e) => [e.chave, 0]));
    const geral = { total: estudantes.length, etapas: zerado(), comPendencias: 0 };
    const porCurso = new Map(CURSOS.map((curso) => [curso, { curso, nome: cursoCurto(curso), total: 0, etapas: zerado(), comPendencias: 0, somaPercentual: 0 }]));

    for (const estudante of estudantes) {
        const chave = estudante.curso && porCurso.has(estudante.curso) ? estudante.curso : '';
        if (!porCurso.has(chave)) porCurso.set(chave, { curso: '', nome: SEM_CURSO, total: 0, etapas: zerado(), comPendencias: 0, somaPercentual: 0 });
        const grupo = porCurso.get(chave);
        for (const alvo of [geral, grupo]) {
            alvo.etapas[estudante.etapa] += 1;
            if (estudante.pendencias.length) alvo.comPendencias += 1;
        }
        grupo.total += 1;
        grupo.somaPercentual += estudante.percentual;
    }

    const cursos = [...porCurso.values()].map((grupo) => ({
        ...grupo,
        progressoMedio: grupo.total ? Math.round(grupo.somaPercentual / grupo.total) : 0,
    }));
    return { geral, cursos };
}

module.exports = { listarEstudantes, detalhar, resumir, formatarHoras, ETAPAS_ACOMPANHAMENTO, SEM_CURSO, PRAZO_BANCA_DIAS };
