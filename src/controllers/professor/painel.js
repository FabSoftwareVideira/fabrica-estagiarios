// Tela inicial, painel de estudantes e página de Administração.
const alunosModel = require('../../models/alunos');
const { criarLinksDoPainel } = require('../../utils/linksDoPainel');
const usuariosModel = require('../../models/usuarios');
const bancasModel = require('../../models/bancas');
const rascunhosModel = require('../../models/estagiosRascunhos');
const pendenciasModel = require('../../models/pendenciasProfessor');
const { montarPainel } = require('../../utils/pendenciasProfessor');
const { temAlunosProprios, telaInicial } = require('../../config/papeis');

const TAMANHO_PAGINA = 10;

// a lista de espera não entra na tabela: as solicitações que indicam a pessoa
// como orientador aparecem num destaque, para aprovar
const STATUS_VALIDOS = ['em_andamento', 'aguardando_banca', 'encerrado', 'concluido', 'desligado'];

const CAMPOS_ORDENACAO = ['nome', 'supervisor', 'horas', 'status'];

const STATUS_FILTRO = ['em_andamento', 'aguardando_banca', 'encerrado', 'desligado'];

const SITUACOES_SUPERVISOR = ['andamento', 'concluido', 'desligado'];

// Administração: contas, papéis e configurações. Fica separada das telas de
// alunos e fichas, porque quem administra nem sempre orienta ou supervisiona.
// O setor de estágios também tem a sua Administração, só com o que lhe cabe
// (e-mails automáticos e aprovação de supervisores); usuários e papéis são do administrador.
async function administracao(req, res) {
    res.render('professor_administracao', {
        ehAdmin: req.session.user.cargo === 'admin',
        solicitacoesPendentes: await usuariosModel.contarSupervisoresPendentes(),
    });
}

// Primeira tela depois do login: depende dos papéis da pessoa.
function inicio(req, res) {
    return res.redirect(telaInicial(req.session.user));
}

async function dashboard(req, res) {
    // quem é só servidor não tem estudantes próprios: a lista dele é o acompanhamento
    // a administração tem página própria; a aba antiga só redireciona
    if (req.query.aba === 'administracao') return res.redirect('/professor/administracao');
    if (!temAlunosProprios(req.session.user) && telaInicial(req.session.user) !== '/professor/dashboard') {
        return res.redirect(telaInicial(req.session.user));
    }
    const isSupervisor = req.session.user.cargo === 'supervisor';
    // funções do setor de estágios (aprovar supervisores, arquivar em qualquer
    // etapa, excluir) ficam no Acompanhamento, não no painel de quem orienta
    const aba = 'alunos';

    const busca = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const arquivados = !isSupervisor && req.query.arquivados === '1';
    // indicador "Parados": só quem está sem registrar atividades há muito tempo
    const parados = !isSupervisor && !arquivados && req.query.parados === '1';
    const campoOrdenacao = CAMPOS_ORDENACAO.includes(req.query.ordenar) ? req.query.ordenar : null;
    const direcao = req.query.dir === 'desc' ? 'desc' : 'asc';
    const ordenacao = { campo: campoOrdenacao, direcao };

    // o formulário envia "f=1" mesmo quando nenhum status está marcado,
    // pra diferenciar "sem filtro" (todos) do primeiro acesso (padrão)
    const filtroEnviado = req.query.f === '1'
        || req.query.status !== undefined
        || req.query.situacao !== undefined
        || req.query.q
        || arquivados
        || parados
        || req.query.pagina !== undefined;

    // O supervisor não distingue as fases internas do estágio: enxerga apenas
    // "em andamento" (horas ainda não cumpridas) ou "concluído" (horas cumpridas).
    const situacoesSupervisor = [...new Set([].concat(req.query.situacao || []))]
        .filter((s) => SITUACOES_SUPERVISOR.includes(s));

    let status;
    if (isSupervisor) {
        // sem situação marcada: todos, inclusive os desligados que ainda podem ser cancelados
        const porSituacao = { andamento: ['lista_espera', 'em_andamento'], concluido: ['concluido'], desligado: ['desligado'] };
        status = situacoesSupervisor.flatMap((s) => porSituacao[s]);
    } else {
        status = [...new Set([].concat(req.query.status || []))]
            .filter((s) => STATUS_VALIDOS.includes(s));
        if (!filtroEnviado && status.length === 0) {
            status = [...STATUS_FILTRO];
        }
    }

    let pagina = parseInt(req.query.pagina, 10);
    if (!Number.isFinite(pagina) || pagina < 1) pagina = 1;

    const filtros = { q: busca, status, situacao: situacoesSupervisor, arquivados, parados };

    // pendências, indicadores e etapas de cada estudante (orientador e supervisor do IFC)
    const paraAprovar = isSupervisor ? [] : await rascunhosModel.listarSolicitacoes({ orientadorId: req.session.user.id });
    const painelProfessor = isSupervisor ? null : montarPainel({
        estudantes: await pendenciasModel.listarSituacoes(req.session.user.id),
        solicitacoes: paraAprovar,
        professorId: req.session.user.id,
    });

    const consultar = () => alunosModel.listar({
        status,
        busca,
        arquivados,
        // o painel mostra só os estudantes da própria pessoa, também para o
        // administrador e o setor de estágios: a visão de todos é o Acompanhamento
        professorId: isSupervisor ? null : req.session.user.id,
        supervisorId: isSupervisor ? req.session.user.id : null,
        limite: TAMANHO_PAGINA,
        offset: (pagina - 1) * TAMANHO_PAGINA,
        ordenarPor: campoOrdenacao,
        direcao,
        somenteIds: parados ? painelProfessor.parados : null,
    });

    // bancas em que o professor participa aparecem em destaque no painel
    const minhasBancas = isSupervisor ? [] : await bancasModel.listarProximasDoProfessor(req.session.user.id);
    // destaque do supervisor: quem cumpriu as horas e ainda falta a FAC
    const facPendentes = isSupervisor
        ? await alunosModel.listarPendentesFac(req.session.user.id)
        : [];

    let resultado = await consultar();
    const totalPaginas = Math.max(1, Math.ceil(resultado.total / TAMANHO_PAGINA));

    if (pagina > totalPaginas) {
        pagina = totalPaginas;
        resultado = await consultar();
    }

    const filtroPersonalizado = isSupervisor
        ? Boolean(busca || (situacoesSupervisor.length > 0 && situacoesSupervisor.length < SITUACOES_SUPERVISOR.length))
        : Boolean(filtroEnviado);

    res.render('professor_dashboard', {
        aba,
        alunos: resultado.alunos,
        total: resultado.total,
        pagina,
        totalPaginas,
        tamanhoPagina: TAMANHO_PAGINA,
        filtros,
        filtroPersonalizado,
        ordenacao,
        minhasBancas,
        paraAprovar,
        facPendentes,
        painelProfessor,
        links: criarLinksDoPainel({ aba, filtros, ordenacao, supervisor: isSupervisor }),
    });
}

module.exports = { administracao, inicio, dashboard };
