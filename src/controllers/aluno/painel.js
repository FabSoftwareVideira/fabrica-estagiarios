// Tela inicial do estudante.
const alunosModel = require('../../models/alunos');
const atividadesModel = require('../../models/atividades');
const desligamentosModel = require('../../models/desligamentos');
const faasModel = require('../../models/faas');
const faposModel = require('../../models/fapos');
const facsModel = require('../../models/facs');
const fichasRascunhosModel = require('../../models/fichasRascunhos');
const bancasModel = require('../../models/bancas');
const { SITUACOES_BANCA } = require('../../utils/bancas');
const faresModel = require('../../models/fares');
const { dataLocalIso } = require('../../utils/datas');
const { conquistas, previsaoTermino } = require('../../utils/progressoEstagio');
const { DIAS_TRABALHO } = require('../../utils/horarioTrabalho');
const relatoriosModel = require('../../models/relatorios');
const { SITUACOES_RELATORIO } = require('../../config/relatorio');
const rascunhosEstagioModel = require('../../models/estagiosRascunhos');
const { dadosCalendario } = require('../../services/calendarioAtividades');

const { escalaDoAluno } = require('../../public/js/escala-atividade');

async function dashboard(req, res) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    const fapoSalva = await faposModel.buscarPorAluno(req.session.user.id);
    const faaSalva = await faasModel.buscarPorAluno(req.session.user.id);
    const faaRascunho = await fichasRascunhosModel.buscar(req.session.user.id, 'FAA');

    const horasRealizadas = Number(aluno.horas_realizadas);
    const horasPendentes = Number(aluno.horas_pendentes);
    const cargaHoraria = aluno.carga_horaria;
    const percentual = cargaHoraria > 0 ? Math.min(100, Math.round((horasRealizadas / cargaHoraria) * 100)) : 0;

    const progresso = { horasRealizadas, horasPendentes, cargaHoraria, atividades };

    res.render('aluno_dashboard', {
        aluno,
        // na lista de espera, o estudante cadastra o próprio estágio para o setor aprovar
        solicitacaoEstagio: aluno.status === 'lista_espera' ? await rascunhosEstagioModel.buscarDoAluno(aluno.usuario_id) : null,
        atividades,
        abaInicial: ['atividades', 'fichas'].includes(req.query.aba) ? req.query.aba : 'resumo',
        fapoSalva,
        facSalva: await facsModel.buscarPorAluno(req.session.user.id),
        banca: await bancasModel.buscarPorAluno(req.session.user.id),
        situacoesBanca: SITUACOES_BANCA,
        faaSalva,
        faaRascunho,
        horasRealizadas,
        horasPendentes,
        cargaHoraria,
        horasRestantes: Math.max(0, cargaHoraria - horasRealizadas),
        percentual,
        conquistas: aluno.status === 'lista_espera' ? null : conquistas(progresso),
        previsaoTermino: aluno.status === 'em_andamento' && !aluno.arquivado ? previsaoTermino(progresso) : null,
        encerrado: Boolean(aluno.encerrado_em),
        fareSalva: aluno.encerrado_em ? await faresModel.buscarPorAluno(req.session.user.id) : null,
        calendario: dadosCalendario(atividades),
        escalaRegistrada: escalaDoAluno(aluno),
        horariosTrabalho: aluno.horario_trabalho || {},
        diasTrabalho: DIAS_TRABALHO,
        desligamentos: await desligamentosModel.listar(req.session.user.id),
        relatorio: await relatoriosModel.buscar(aluno.usuario_id, aluno.versao_estagio),
        situacoesRelatorio: SITUACOES_RELATORIO,
        hoje: dataLocalIso(),
    });
}

module.exports = { dashboard };
