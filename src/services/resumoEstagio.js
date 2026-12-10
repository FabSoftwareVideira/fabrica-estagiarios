// Resumo do estágio do próprio estudante, para quem consulta fora das telas
// (servidor MCP). Usa as mesmas fontes do painel do estudante: buscarPorUsuarioId
// para as horas, estagioStatus para a situação, etapasDoEstagio para o que falta
// e aguardandoAprovacao para quem ainda não tem o estágio aprovado.
const alunosModel = require('../models/alunos');
const atividadesModel = require('../models/atividades');
const bancasModel = require('../models/bancas');
const faasModel = require('../models/faas');
const facsModel = require('../models/facs');
const faposModel = require('../models/fapos');
const faresModel = require('../models/fares');
const relatoriosModel = require('../models/relatorios');
const { aguardandoAprovacao } = require('../middleware/auth');
const { estagioStatus } = require('../config/status');
const { SITUACOES_RELATORIO } = require('../config/relatorio');
const { SITUACOES_BANCA } = require('../utils/bancas');
const { etapasDoEstagio } = require('../utils/etapasEstagio');
const { previsaoTermino } = require('../utils/progressoEstagio');
const { formatarDataBr } = require('../utils/datas');

const SEM_CADASTRO = {
    situacao: { chave: 'sem_cadastro', rotulo: 'Sem cadastro de estágio' },
    mensagem: 'Ainda não há cadastro de estágio. Use "Iniciar meu estágio" na tela inicial do sistema.',
};
const EM_ANALISE = {
    situacao: { chave: 'aguardando_aprovacao', rotulo: 'Cadastro em análise' },
    mensagem: 'O cadastro do estágio está em análise pelo setor de estágios. Os dados aparecem aqui depois da aprovação.',
};

// Estudante, com as horas já somadas; null quando não há o que mostrar.
async function estudanteComEstagio(usuarioId) {
    const aluno = await alunosModel.buscarPorUsuarioId(usuarioId);
    if (!aluno) return { vazio: SEM_CADASTRO };
    if (await aguardandoAprovacao(aluno)) return { vazio: EM_ANALISE };
    return { aluno };
}

function situacaoDe(aluno) {
    const st = estagioStatus(aluno);
    return { chave: st.chave, rotulo: st.label };
}

async function meuEstagio(usuarioId) {
    const { aluno, vazio } = await estudanteComEstagio(usuarioId);
    if (vazio) return vazio;
    const banca = await bancasModel.buscarPorAluno(usuarioId);
    return {
        situacao: situacaoDe(aluno),
        estudante: aluno.nome,
        curso: aluno.curso,
        concedente: aluno.empresa || null,
        supervisor: aluno.supervisor_nome || null,
        orientador: aluno.orientador_nome || null,
        carga_horaria: aluno.carga_horaria,
        estagio_obrigatorio: aluno.estagio_obrigatorio ?? null,
        horas_cumpridas_em: aluno.horas_cumpridas_em ? formatarDataBr(aluno.horas_cumpridas_em) : null,
        encerrado_em: aluno.encerrado_em ? formatarDataBr(aluno.encerrado_em) : null,
        ...(aluno.desligamento_id ? {
            desligamento: {
                registrado_em: formatarDataBr(aluno.desligado_em),
                observacao: 'Enquanto não começar outro estágio, o desligamento pode ser cancelado pelo orientador ou pelo setor de estágios.',
            },
        } : {}),
        banca: banca ? {
            situacao: SITUACOES_BANCA[banca.situacao] || banca.situacao,
            data: formatarDataBr(banca.data),
            horario: banca.hora_inicio && banca.hora_fim ? `${banca.hora_inicio} às ${banca.hora_fim} (horário de Brasília)` : null,
            local: banca.sala || null,
            link_reuniao: banca.link_reuniao || null,
            avaliadores: [banca.avaliador_1_nome, banca.avaliador_2_nome].filter(Boolean),
        } : null,
    };
}

async function minhasHoras(usuarioId) {
    const { aluno, vazio } = await estudanteComEstagio(usuarioId);
    if (vazio) return vazio;
    const atividades = await atividadesModel.listarPorAluno(usuarioId);
    const validadas = Number(aluno.horas_realizadas);
    const aguardando = Number(aluno.horas_pendentes);
    const carga = aluno.carga_horaria;
    const emAndamento = aluno.status === 'em_andamento' && !aluno.arquivado;
    const pendentes = atividades.filter((a) => a.status_validacao === 'pendente');
    const invalidadas = atividades.filter((a) => a.status_validacao === 'invalidada');
    const resumoAtividade = (a) => ({ data: formatarDataBr(a.data), horas: Number(a.horas), descricao: a.descricao });
    return {
        situacao: situacaoDe(aluno),
        carga_horaria: carga,
        horas_validadas: validadas,
        horas_aguardando_validacao: aguardando,
        horas_que_faltam: Math.max(0, carga - validadas),
        percentual_validado: carga > 0 ? Math.min(100, Math.round((validadas / carga) * 100)) : 0,
        previsao_termino: emAndamento
            ? previsaoTermino({ horasRealizadas: validadas, horasPendentes: aguardando, cargaHoraria: carga, atividades })
            : null,
        observacao: 'Só as horas validadas pelo supervisor contam para a carga horária.',
        atividades_aguardando_validacao: pendentes.slice(0, 10).map(resumoAtividade),
        atividades_invalidadas: invalidadas.slice(0, 10).map(resumoAtividade),
    };
}

async function minhasPendencias(usuarioId) {
    const { aluno, vazio } = await estudanteComEstagio(usuarioId);
    if (vazio) return vazio;
    const situacao = situacaoDe(aluno);
    if (aluno.desligamento_id || (aluno.status === 'lista_espera' && !aluno.arquivado)) {
        return {
            situacao,
            etapas: [],
            mensagem: 'Não há estágio em curso. Cadastre o novo estágio no sistema e envie para aprovação do setor de estágios.',
        };
    }
    const encerrado = Boolean(aluno.encerrado_em);
    const relatorio = await relatoriosModel.buscar(usuarioId, aluno.versao_estagio);
    const etapas = etapasDoEstagio({
        aluno,
        encerrado,
        horasRealizadas: Number(aluno.horas_realizadas),
        cargaHoraria: aluno.carga_horaria,
        fac: await facsModel.buscarPorAluno(usuarioId),
        faa: await faasModel.buscarPorAluno(usuarioId),
        fapo: await faposModel.buscarPorAluno(usuarioId),
        fare: await faresModel.buscarPorAluno(usuarioId),
        banca: await bancasModel.buscarPorAluno(usuarioId),
        relatorio,
        mostrarNotas: false,
    });
    const atual = etapas.find((e) => !e.feito);
    return {
        situacao,
        etapas: etapas.map(({ titulo, quem, feito, detalhe }) => ({ etapa: titulo, responsavel: quem, concluida: feito, detalhe })),
        etapa_atual: atual ? { etapa: atual.titulo, responsavel: atual.quem, detalhe: atual.detalhe } : null,
        relatorio: relatorio ? (SITUACOES_RELATORIO[relatorio.situacao] || {}).rotulo || relatorio.situacao : null,
        observacao: 'FAA: autoavaliação do estudante; FAC: avaliação do supervisor; FAPO: avaliação do orientador; '
            + 'ata: avaliação final da banca, que o orientador publica no SIPAC com a banca como assinante; o setor de estágios registra o recebimento.',
    };
}

module.exports = { meuEstagio, minhasHoras, minhasPendencias, situacaoDe };
