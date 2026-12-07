const router = require('express').Router();
const { requireRole, requireAdmin, requireNomeConfirmado, setFlash } = require('../middleware/auth');
const alunosModel = require('../models/alunos');
const atividadesModel = require('../models/atividades');
const desligamentosModel = require('../models/desligamentos');
const concedentesModel = require('../models/concedentes');
const rascunhosModel = require('../models/estagiosRascunhos');
const dadosEstagio = require('../utils/dadosEstagio');
const { formatarDocumento } = require('../utils/documento');
const { criarLinksDoPainel } = require('../utils/linksDoPainel');
const usuariosModel = require('../models/usuarios');
const professoresModel = require('../models/professores');
const relatorioSemanalModel = require('../models/relatorioSemanal');
const { executar: enviarRelatorioSemanal } = require('../scripts/enviarRelatorioSemanalSupervisores');
const faasModel = require('../models/faas');
const faposModel = require('../models/fapos');
const fichasRascunhosModel = require('../models/fichasRascunhos');
const relatoriosModel = require('../models/relatorios');
const { SITUACOES_RELATORIO } = require('../config/relatorio');
const facsModel = require('../models/facs');
const faresModel = require('../models/fares');
const { gerarFapoPdf } = require('../services/fapoPdf');
const { ADMIN_PRINCIPAL_EMAIL } = require('../config/constants');
const avatares = require('../config/avatares');
const { DIAS_TRABALHO, validarHorarioTrabalho } = require('../utils/horarioTrabalho');
const { CURSOS, ehCurso } = require('../config/cursos');
const bancasModel = require('../models/bancas');
const acompanhamentoModel = require('../models/acompanhamento');
const { validarResponsaveis } = require('../utils/responsaveis');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../utils/matricula');
const { PAPEIS, CHAVES_PAPEIS, papeisDoPerfil, veTodosOsEstagios, temAlunosProprios, telaInicial } = require('../config/papeis');
const { podeVerAluno, podeArquivar, lerCargaHoraria } = require('../utils/acessoAluno');
const { avisarConclusaoDasHoras, enviarAvisoManual, textoDoAviso } = require('../services/avisoConclusao');
const configuracoesEmailModel = require('../models/configuracoesEmail');
const indicadoresModel = require('../models/indicadores');
const backups = require('../services/backups');
const { executarMigracoes } = require('../scripts/runMigrations');
const { celulaCsv } = require('../utils/bancas');
const { conferirFormulario } = require('../utils/versaoEstagio');

// Acompanhamento geral: administradores e servidores do setor de estágios.
// Curso do estudante: o orientador dele, o administrador e o setor de estágios.
function podeAlterarCurso(user, aluno) {
    return Number(aluno.orientador_id) === Number(user.id) || veTodosOsEstagios(user);
}

function requireVisaoGeral(req, res, next) {
    if (veTodosOsEstagios(req.session.user)) return next();
    setFlash(req, 'error', 'Apenas administradores e servidores do setor de estágios têm acesso a essa área.');
    return res.redirect('/professor/dashboard');
}

router.use(requireRole('professor'));

// Identificadores na URL (/aluno/:id, /usuarios/:id, ...): só inteiros positivos
// que cabem na coluna. O resto é página inexistente, não erro do banco.
const ROTAS_COM_ID = /^\/(?:aluno|cadastro-aluno|usuarios|supervisores|professores)\/([^/]+)(?:\/atividade\/([^/]+))?/;
const idNaUrlValido = (valor) => /^[1-9]\d{0,9}$/.test(valor) && Number(valor) <= 2147483647;
router.use((req, res, next) => {
    const partes = req.path.match(ROTAS_COM_ID);
    if (!partes || partes[1] === 'novo') return next();
    if (idNaUrlValido(partes[1]) && (partes[2] === undefined || idNaUrlValido(partes[2]))) return next();
    return res.status(404).render('404');
});

router.use(async (req, res, next) => {
    const user = req.session.user;
    const perfil = await professoresModel.buscarPorUsuarioId(user.id);
    if (!perfil) return res.redirect('/login');

    user.cargo = perfil.cargo;
    user.papeis = papeisDoPerfil(perfil);
    user.supervisorAprovado = perfil.aprovado;
    if (perfil.cargo !== 'supervisor') return next();
    if (!perfil.aprovado) return res.redirect('/supervisor/pendente');

    const caminhoPermitido = (req.method === 'GET' && [
        '/dashboard',
        '/completar-cadastro',
    ].includes(req.path))
        || (req.method === 'POST' && req.path === '/completar-cadastro')
        || (req.method === 'GET' && /^\/aluno\/\d+$/.test(req.path))
        || (req.method === 'POST' && /^\/aluno\/\d+\/atividade\/\d+\/(validar|invalidar)$/.test(req.path))
        || (req.method === 'POST' && /^\/aluno\/\d+\/desligar$/.test(req.path))
        || (req.method === 'POST' && /^\/desligamentos\/\d+\/reverter$/.test(req.path))
        || (/^\/aluno\/\d+\/fac(?:\/pdf)?$/.test(req.path) && ['GET', 'POST'].includes(req.method))
        // o supervisor não acessa FAA, FAPO, banca nem ata (FARE); só a ficha
        // de acompanhamento das atividades dos seus supervisionados
        || (req.method === 'GET' && /^\/aluno\/\d+\/ficha-acompanhamento$/.test(req.path));
    if (!caminhoPermitido) return res.redirect('/professor/dashboard');

    const alunoMatch = req.path.match(/^\/aluno\/(\d+)/);
    if (alunoMatch) {
        const aluno = await alunosModel.buscarPorUsuarioId(alunoMatch[1]);
        if (!aluno || Number(aluno.supervisor_id) !== Number(user.id)) {
            return res.status(403).send('Você não tem acesso a este estudante.');
        }
    }

    next();
});

// completar-cadastro fica ANTES do requireNomeConfirmado de propósito:
// é justamente a rota que resolve a pendência (nome incompleto vindo do GitHub).
router.get('/completar-cadastro', async (req, res) => {
    const usuario = await usuariosModel.buscarPorId(req.session.user.id);
    if (usuario && usuario.nome_confirmado) return res.redirect('/professor/dashboard');
    res.render('professor_completar_cadastro', {
        nomeAtual: usuario ? usuario.nome : '',
        avatares,
        selectedAvatar: usuario ? (usuario.avatar_emoji || '') : '',
    });
});

router.post('/completar-cadastro', async (req, res) => {
    const nome = String(req.body.nome ?? '').trim();
    const avatarEmoji = (typeof req.body.avatarEmoji === 'string' ? req.body.avatarEmoji.trim() : '') || null;
    if (!nome || nome.length > 150 || (avatarEmoji && !avatares.some((avatar) => avatar.emoji === avatarEmoji))) {
        setFlash(req, 'error', 'Informe seu nome completo. O avatar é opcional.');
        return res.redirect('/professor/completar-cadastro');
    }
    const usuario = await usuariosModel.confirmarNome(req.session.user.id, nome);
    await usuariosModel.atualizarAvatar(req.session.user.id, avatarEmoji);
    req.session.user.nome = usuario.nome;
    req.session.user.avatarEmoji = avatarEmoji;
    setFlash(req, 'success', 'Cadastro concluído com sucesso.');
    res.redirect('/professor/dashboard');
});

router.use(requireNomeConfirmado);
router.use(require('./fichas'));
router.use(require('./fac'));
router.use(require('./bancas'));
router.use(require('./estagios'));
router.use(require('./concedentes'));

const TAMANHO_PAGINA = 10;
const TAMANHO_PAGINA_USUARIOS = 10;
// a lista de espera não entra no painel: aprovar cadastros é do setor de estágios
const STATUS_VALIDOS = ['em_andamento', 'aguardando_banca', 'encerrado', 'concluido', 'desligado'];
const CAMPOS_ORDENACAO = ['nome', 'supervisor', 'horas', 'status'];
const STATUS_FILTRO = ['em_andamento', 'aguardando_banca', 'encerrado', 'desligado'];
const SITUACOES_SUPERVISOR = ['andamento', 'concluido', 'desligado'];
const CAMPOS_ORDENACAO_USUARIOS = ['nome', 'email', 'tipo', 'situacao', 'criado_em'];

// Administração: contas, papéis e configurações. Fica separada das telas de
// alunos e fichas, porque quem administra nem sempre orienta ou supervisiona.
// O setor de estágios também tem a sua Administração, só com o que lhe cabe
// (e-mails automáticos e aprovação de supervisores); usuários e papéis são do administrador.
router.get('/administracao', requireVisaoGeral, async (req, res) => {
    res.render('professor_administracao', {
        ehAdmin: req.session.user.cargo === 'admin',
        solicitacoesPendentes: await usuariosModel.contarSupervisoresPendentes(),
    });
});

// Primeira tela depois do login: depende dos papéis da pessoa.
router.get('/inicio', (req, res) => res.redirect(telaInicial(req.session.user)));

router.get('/dashboard', async (req, res) => {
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

    const filtros = { q: busca, status, situacao: situacoesSupervisor, arquivados };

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
        facPendentes,
        links: criarLinksDoPainel({ aba, filtros, ordenacao, supervisor: isSupervisor }),
    });
});

router.post('/desligamentos/:id/reverter', async (req, res) => {
    if (!idNaUrlValido(req.params.id)) return res.status(404).send('Desligamento não encontrado.');
    try {
        const resultado = await desligamentosModel.reverter(req.params.id, req.session.user.id, veTodosOsEstagios(req.session.user));
        const horario = resultado.horarioRecuperado ? '' : ' A escala anterior não foi salva; peça ao orientador ou à gestão que a informe novamente.';
        const aviso = await avisarConclusaoDasHoras(resultado.alunoId);
        setFlash(req, 'success', 'Desligamento revertido. O estágio anterior foi retomado; eventual banca cancelada permanece cancelada.' + horario + textoDoAviso(aviso));
        return res.redirect(`/professor/aluno/${resultado.alunoId}`);
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect('/professor/dashboard');
    }
});

function dataLocalIso(data = new Date()) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const dia = String(data.getDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
}

function dataParaInput(valor) {
    if (!valor) return '';
    if (typeof valor === 'string') return valor.slice(0, 10);

    const data = valor instanceof Date ? valor : new Date(valor);
    return Number.isNaN(data.getTime()) ? '' : dataLocalIso(data);
}

function dataIsoValida(valor) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;

    const [ano, mes, dia] = valor.split('-').map(Number);
    const data = new Date(ano, mes - 1, dia);

    return data.getFullYear() === ano
        && data.getMonth() === mes - 1
        && data.getDate() === dia;
}

async function requireOrientadorFapo(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }

    if (aluno.status !== 'concluido') {
        setFlash(req, 'error', 'A FAPO só pode ser gerada após a conclusão do estágio.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o professor orientador do estagiário pode gerar a FAPO.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    // com o estágio encerrado a FAPO vira só consulta (o PDF continua liberado)
    if (aluno.encerrado_em && !req.path.endsWith('/pdf')) {
        setFlash(req, 'error', 'O estágio foi encerrado, então a FAPO não pode mais ser alterada. Baixe o PDF ou reabra a ata.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    req.aluno = aluno;
    next();
}

router.get('/aluno/:id', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    if (!await podeVerAluno(req.session.user, aluno)) {
        setFlash(req, 'error', 'Você não tem acesso aos dados deste estudante.');
        return res.redirect('/professor/inicio');
    }

    const [atividades, professores, supervisores, supervisoresInternos, fapo, faa, fare, fac, fapoRascunho, facRascunho] = await Promise.all([
        atividadesModel.listarPorAluno(req.params.id),
        usuariosModel.listarProfessores(),
        usuariosModel.listarSupervisores(),
        usuariosModel.listarSupervisoresInternos(),
        faposModel.buscarPorAluno(req.params.id),
        faasModel.buscarPorAluno(req.params.id),
        faresModel.buscarPorAluno(req.params.id),
        facsModel.buscarPorAluno(req.params.id),
        fichasRascunhosModel.buscar(req.params.id, 'FAPO'),
        fichasRascunhosModel.buscar(req.params.id, 'FAC'),
    ]);
    const relatorio = req.session.user.cargo === 'supervisor' ? null : await relatoriosModel.buscar(aluno.usuario_id, aluno.versao_estagio);

    const ehOrientador = Number(aluno.orientador_id) === Number(req.session.user.id);
    const encerrado = Boolean(aluno.encerrado_em);
    const podeGerarFapo = aluno.status === 'concluido' && ehOrientador && !encerrado;
    // o supervisor externo não vê a banca (nem as fichas do orientador e do estudante)
    const banca = req.session.user.cargo === 'supervisor' ? null : await bancasModel.buscarPorAluno(aluno.usuario_id);
    const podeValidarAtividades = !aluno.arquivado
        && !encerrado
        && Number(aluno.supervisor_id) === Number(req.session.user.id);

    res.render('professor_aluno', {
        aluno,
        // campos novos do estágio (Editar estágio)
        camposEstagio: dadosEstagio.camposDoAluno(aluno),
        concedentes: await concedentesModel.listarParaSelecao(aluno.concedente_id || null),
        anosCurso: dadosEstagio.ANOS_CURSO, tiposEstagio: dadosEstagio.TIPOS_ESTAGIO, rotuloAno: dadosEstagio.rotuloAno,
        limiteAtividades: dadosEstagio.LIMITE_ATIVIDADES, minimoAtividades: dadosEstagio.MINIMO_ATIVIDADES, formatarDocumento,
        diasTrabalho: DIAS_TRABALHO,
        atividades,
        professores,
        supervisores,
        supervisoresInternos,
        podeGerarFapo,
        fac,
        ehSupervisor: Number(aluno.supervisor_id) === Number(req.session.user.id),
        podeValidarAtividades,
        ehOrientador,
        gestor: veTodosOsEstagios(req.session.user),
        encerrado,
        fapo,
        fapoRascunho,
        faa,
        fare,
        facRascunho,
        relatorio,
        situacoesRelatorio: SITUACOES_RELATORIO,
        banca,
        bancaRealizada: req.session.user.cargo === 'supervisor'
            ? (await bancasModel.buscarPorAluno(aluno.usuario_id))?.situacao === 'realizada'
            : banca?.situacao === 'realizada',
        desligamentos: (ehOrientador || veTodosOsEstagios(req.session.user))
            ? await desligamentosModel.listar(aluno.usuario_id) : [],
        cursos: CURSOS,
        aba: typeof req.query.aba === 'string' ? req.query.aba : '',
    });
});

router.post('/aluno/:id/desligar', async (req, res) => {
    req.aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!req.aluno) return res.status(404).send('Estudante não encontrado.');
    if (!conferirFormulario(req, res, `/professor/aluno/${req.params.id}`)) return;
    const motivo = String(req.body.motivo ?? '').trim();
    if (!motivo || motivo.length > 200) {
        setFlash(req, 'error', 'Informe o motivo do desligamento, com até 200 caracteres.');
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
    try {
        const resultado = await desligamentosModel.desligar(req.params.id, req.session.user.id,
            req.aluno.versao_estagio, veTodosOsEstagios(req.session.user), motivo);
        const aviso = resultado.bancaCancelada
            ? ' A banca agendada foi cancelada; avise os participantes por outro meio.' : '';
        setFlash(req, 'success', 'Desligamento registrado. Comunique o estudante por outro meio.' + aviso);
        return res.redirect(veTodosOsEstagios(req.session.user) ? `/professor/aluno/${req.params.id}` : '/professor/dashboard');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
});

router.post('/aluno/:id/desligamentos/:desligamentoId/confirmar', async (req, res) => {
    if (!idNaUrlValido(req.params.desligamentoId)) return res.status(404).send('Desligamento não encontrado.');
    if (!req.body || req.body.ficha_assinada !== 'sim') {
        setFlash(req, 'error', 'Confirme o recebimento da ficha assinada em todas as páginas.');
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
    try {
        await desligamentosModel.confirmar(req.params.desligamentoId, req.params.id,
            req.session.user.id, veTodosOsEstagios(req.session.user));
        setFlash(req, 'success', 'Horas validadas do estágio anterior aproveitadas.');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
    }
    return res.redirect(`/professor/aluno/${req.params.id}`);
});

// Dados cadastrais do estudante (nome, e-mail, matrícula e curso): administrador
// e setor de estágios. Preferências pessoais, como o avatar, ficam com o estudante.
router.post('/aluno/:id/dados', requireVisaoGeral, async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    const voltar = `/professor/aluno/${aluno.usuario_id}?aba=dados`;
    const erro = (mensagem) => { setFlash(req, 'error', mensagem); return res.redirect(voltar); };
    if (aluno.arquivado || aluno.encerrado_em) return erro('Não é possível alterar os dados de um estágio arquivado ou encerrado.');

    const nome = String(req.body.nome ?? '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const { valida: matriculaValida, valor: matricula } = lerMatricula(req.body.matricula);
    const curso = typeof req.body.curso === 'string' ? req.body.curso : '';
    if (!nome || nome.length > 150 || !emailValido(email)) return erro('Informe o nome completo e um e-mail válido.');
    if (!matriculaValida) return erro(MENSAGEM_MATRICULA);
    if (!ehCurso(curso)) return erro('Selecione um curso.');
    const mesmoEmail = await usuariosModel.buscarPorEmail(email);
    if (mesmoEmail && Number(mesmoEmail.id) !== Number(aluno.usuario_id)) return erro('Já existe um cadastro com este e-mail.');
    const mesmaMatricula = matricula ? await alunosModel.buscarPorMatricula(matricula) : null;
    if (mesmaMatricula && Number(mesmaMatricula.usuario_id) !== Number(aluno.usuario_id)) return erro('Já existe um cadastro com esta matrícula.');

    try {
        await usuariosModel.atualizarDadosAdmin(aluno.usuario_id, nome, email);
        await alunosModel.atualizarMatricula(aluno.usuario_id, matricula);
        await alunosModel.atualizarCurso(aluno.usuario_id, curso);
    } catch (err) {
        console.error('[professor/aluno/dados] erro ao atualizar dados:', err.message);
        return erro(err.code === '23505' ? 'O e-mail ou a matrícula já está em uso.' : 'Não foi possível salvar os dados do estudante. Tente novamente.');
    }
    setFlash(req, 'success', 'Dados do estudante atualizados.');
    return res.redirect(voltar);
});

router.post('/aluno/:id/curso', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    const voltar = `/professor/aluno/${aluno.usuario_id}?aba=dados`;
    if (!podeAlterarCurso(req.session.user, aluno)) {
        setFlash(req, 'error', 'Apenas o orientador do estudante, um administrador ou o setor de estágios pode alterar o curso.');
        return res.redirect(voltar);
    }
    if (aluno.arquivado || aluno.encerrado_em) {
        setFlash(req, 'error', 'Não é possível alterar o curso de um estágio arquivado ou encerrado.');
        return res.redirect(voltar);
    }

    const curso = typeof req.body.curso === 'string' ? req.body.curso : '';
    if (!ehCurso(curso)) {
        setFlash(req, 'error', 'Selecione um dos cursos técnicos disponíveis.');
        return res.redirect(voltar);
    }

    try {
        await alunosModel.atualizarCurso(aluno.usuario_id, curso);
        setFlash(req, 'success', 'Curso do estudante atualizado.');
    } catch (err) {
        console.error('[professor/aluno/curso] erro ao atualizar curso:', err.message);
        setFlash(req, 'error', 'Não foi possível atualizar o curso do estudante. Tente novamente.');
    }
    return res.redirect(voltar);
});

router.get('/aluno/:id/fapo', requireOrientadorFapo, async (req, res) => {
    const fapoSalva = await faposModel.buscarPorAluno(req.params.id);
    const rascunhoSalvo = await fichasRascunhosModel.buscar(req.params.id, 'FAPO');

    res.render('professor_fapo', {
        aluno: req.aluno,
        fapoSalva,
        rascunhoSalvo,
        nota: rascunhoSalvo?.dados.nota ?? (fapoSalva ? Number(fapoSalva.nota) : ''),
        comentarios: rascunhoSalvo?.dados.comentarios ?? fapoSalva?.comentarios ?? '',
        dataAssinatura: rascunhoSalvo?.dados.data_assinatura ?? (fapoSalva ? dataParaInput(fapoSalva.data_assinatura) : dataLocalIso()),
        hoje: dataLocalIso(),
    });
});

router.post('/aluno/:id/fapo', requireOrientadorFapo, async (req, res) => {
    if (!conferirFormulario(req, res, `/professor/aluno/${req.params.id}/fapo`)) return;
    const contexto = { versao: req.aluno.versao_estagio, papel: 'orientador_id', usuarioId: req.session.user.id };
    const acao = ['salvar', 'rascunho'].includes(req.body.acao) ? req.body.acao : 'salvar_pdf';
    if (acao === 'rascunho') {
        const campo = (valor, limite = 1500) => typeof valor === 'string' ? valor.slice(0, limite) : '';
        try {
            await fichasRascunhosModel.salvar(req.params.id, 'FAPO', {
                nota: campo(req.body.nota, 10),
                comentarios: campo(req.body.comentarios),
                data_assinatura: campo(req.body.data_assinatura, 10),
            }, contexto);
            setFlash(req, 'success', 'Rascunho da FAPO salvo. Você poderá continuar o preenchimento mais tarde.');
        } catch (err) {
            console.error('[professor/fapo] erro ao salvar rascunho:', err.message);
            setFlash(req, 'error', 'Não foi possível salvar o rascunho da FAPO. Tente novamente.');
        }
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
    const notaBruta = req.body.nota;
    const nota = Number(notaBruta);
    const comentarios = (req.body.comentarios || '').trim();
    const dataAssinatura = req.body.data_assinatura || '';

    const dadosInvalidos = String(notaBruta ?? '').trim() === ''
        || !Number.isFinite(nota)
        || nota < 0
        || nota > 10
        || !dataIsoValida(dataAssinatura);

    if (dadosInvalidos) {
        setFlash(req, 'error', 'Preencha todos os campos obrigatórios com nota entre 0 e 10.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    try {
        await faposModel.salvar({
            alunoId: req.params.id,
            nota,
            comentarios,
            dataAssinatura,
            contexto,
        });
    } catch (err) {
        console.error('[professor/fapo] erro ao salvar ficha:', err.message);
        setFlash(req, 'error', 'Não foi possível salvar a FAPO. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    if (acao === 'salvar') {
        setFlash(req, 'success', 'FAPO salva. O estagiário poderá gerar o PDF na área de fichas.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    try {
        const pdfBytes = await gerarFapoPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || '',
            nota,
            comentarios,
            dataAssinatura,
        });

        const nomeBase = String(req.aluno.nome)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'aluno';

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="FAPO-${nomeBase}.pdf"`);
        return res.send(Buffer.from(pdfBytes));
    } catch (err) {
        console.error('[professor/fapo] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'A FAPO foi salva, mas não foi possível gerar o PDF. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
});

router.get('/aluno/:id/fapo/pdf', requireOrientadorFapo, async (req, res) => {
    const fapo = await faposModel.buscarPorAluno(req.params.id);

    if (!fapo) {
        setFlash(req, 'error', 'Salve a FAPO antes de gerar o PDF.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    try {
        const pdfBytes = await gerarFapoPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || '',
            nota: Number(fapo.nota),
            comentarios: fapo.comentarios,
            dataAssinatura: dataParaInput(fapo.data_assinatura),
        });

        const nomeBase = String(req.aluno.nome)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'aluno';

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="FAPO-${nomeBase}.pdf"`);
        return res.send(Buffer.from(pdfBytes));
    } catch (err) {
        console.error('[professor/fapo/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAPO. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
});

router.post('/aluno/:id', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    // erros e sucesso voltam para a aba de edição da tela do estudante
    const voltar = `/professor/aluno/${req.params.id}?aba=estagio`;
    req.aluno = aluno;
    if (!conferirFormulario(req, res, voltar)) return;
    if (aluno.arquivado) {
        setFlash(req, 'error', 'Não é possível editar um estágio arquivado. Desarquive primeiro.');
        return res.redirect(voltar);
    }
    if (aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado. Reabra a ata da banca para alterar os dados.');
        return res.redirect(voltar);
    }
    // o orientador do estagiário, o administrador e o setor de estágios editam o estágio
    const ehOrientadorDoAluno = Number(aluno.orientador_id) === Number(req.session.user.id);
    if (!ehOrientadorDoAluno && !veTodosOsEstagios(req.session.user)) {
        setFlash(req, 'error', 'Apenas o orientador do estagiário, um administrador ou o setor de estágios pode editar o estágio.');
        return res.redirect(voltar);
    }
    // a primeira definição do estágio é feita no fluxo de aprovação
    if (aluno.status === 'lista_espera') {
        setFlash(req, 'error', 'Este cadastro ainda aguarda aprovação. Defina o estágio pelo fluxo de aprovação.');
        return res.redirect(`/professor/cadastro-aluno/${aluno.usuario_id}`);
    }

    const { supervisor_id, orientador_id, carga_horaria } = req.body;

    // o curso vem junto no formulário: orientador, administrador e setor de estágios podem trocá-lo
    const cursoInformado = typeof req.body.curso === 'string' ? req.body.curso : '';
    const mudouCurso = Boolean(cursoInformado) && cursoInformado !== aluno.curso;
    if (mudouCurso && !podeAlterarCurso(req.session.user, aluno)) {
        setFlash(req, 'error', 'Apenas o orientador do estudante, um administrador ou o setor de estágios pode alterar o curso.');
        return res.redirect(voltar);
    }
    if (mudouCurso && !ehCurso(cursoInformado)) {
        setFlash(req, 'error', 'Selecione um dos cursos técnicos disponíveis.');
        return res.redirect(voltar);
    }

    // o quadro de horários é opcional: sem dia marcado, fica vazio
    const diasMarcados = [].concat(req.body.dias_trabalho || []).filter(Boolean);
    const { horarioTrabalho, erro: erroHorario } = diasMarcados.length
        ? validarHorarioTrabalho(diasMarcados, req.body)
        : { horarioTrabalho: {} };
    if (erroHorario) {
        setFlash(req, 'error', erroHorario);
        return res.redirect(voltar);
    }

    // A edição não muda a situação: ela vem da aprovação, e "concluído" é
    // recalculado pelo modelo a partir das horas validadas e da carga horária.
    const status = 'em_andamento';

    // depois da aprovação o estágio sempre tem orientador
    if (!orientador_id) {
        setFlash(req, 'error', 'Selecione o professor orientador do estagiário.');
        return res.redirect(voltar);
    }

    const erroResponsaveis = await validarResponsaveis(supervisor_id, orientador_id);
    if (erroResponsaveis) {
        setFlash(req, 'error', erroResponsaveis);
        return res.redirect(voltar);
    }

    // concedente, ano do curso, atividades previstas, tipo e remuneração: na edição,
    // o que ficar em branco mantém o valor atual (estágios antigos não têm esses dados)
    const complemento = await dadosEstagio.validarDadosEstagio(dadosEstagio.lerCampos(req.body), {
        supervisorId: supervisor_id || null, exigir: false, atual: aluno,
    });
    if (complemento.erros.length) {
        setFlash(req, 'error', complemento.erros.map((e) => e.mensagem).join(' '));
        return res.redirect(voltar);
    }
    const empresa = complemento.valores.empresa;
    if (!empresa) {
        setFlash(req, 'error', 'Selecione a empresa ou pessoa concedente do estágio.');
        return res.redirect(voltar);
    }

    const cargaHoraria = lerCargaHoraria(carga_horaria);
    if (cargaHoraria === null) {
        setFlash(req, 'error', 'Informe a carga horária total em horas inteiras, de 1 a 9999.');
        return res.redirect(voltar);
    }

    try {
        await alunosModel.atualizarEstagio(req.params.id, {
            status, empresa, supervisorId: supervisor_id || null, orientadorId: orientador_id || null,
            cargaHoraria, horarioTrabalho, statusAnterior: aluno.status,
            versaoAnterior: aluno.versao_estagio, dados: complemento.valores,
        });
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect(voltar);
    }
    if (mudouCurso) await alunosModel.atualizarCurso(req.params.id, cursoInformado);
    if (complemento.valores.supervisorCpf) await professoresModel.definirCpf(supervisor_id, complemento.valores.supervisorCpf);

    // se a nova carga horária já foi cumprida, o estágio conclui agora
    const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
    setFlash(req, 'success', 'Estágio atualizado com sucesso.' + textoDoAviso(aviso));
    res.redirect(voltar);
});

// ── Validação das horas ───────────────────────────────────────────────────

async function alterarValidacao(req, res, status) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }

    if (aluno.arquivado) {
        setFlash(req, 'error', 'Não é possível validar horas de um estágio arquivado.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado. Reabra a ata da banca para alterar validações.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (Number(aluno.supervisor_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Somente o supervisor atribuído ao estagiário pode validar ou invalidar as atividades.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    const resultado = await atividadesModel.definirValidacao({
        atividadeId: req.params.atividadeId,
        alunoId: req.params.id,
        status,
        validadorId: req.session.user.id,
    });

    if (!resultado) {
        setFlash(req, 'error', 'Atividade não encontrada para este aluno.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (status === 'validada') {
        if (resultado.status === 'concluido' && aluno.status !== 'concluido') {
            const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
            setFlash(req, 'success', 'Horas validadas! O estagiário completou a carga horária e o estágio foi concluído.' + textoDoAviso(aviso));
        } else {
            setFlash(req, 'success', 'Atividade validada com sucesso.');
        }
    } else if (resultado.status === 'em_andamento' && aluno.status === 'concluido') {
        setFlash(req, 'success', 'Atividade invalidada. O estagiário voltou para "Em andamento" e deverá registrar outra atividade.');
    } else {
        setFlash(req, 'success', 'Atividade invalidada. Essas horas não contam mais para a conclusão.');
    }

    res.redirect('/professor/aluno/' + req.params.id);
}

router.post('/aluno/:id/atividade/:atividadeId/validar', (req, res) => alterarValidacao(req, res, 'validada'));
router.post('/aluno/:id/atividade/:atividadeId/invalidar', (req, res) => alterarValidacao(req, res, 'invalidada'));

// Aprovar um cadastro da lista de espera é do setor de estágios (e do
// administrador). Depois de um desligamento, o orientador também cadastra o
// novo estágio do estudante.
function podeCadastrarEstagio(user, aluno, desligamentos) {
    if (veTodosOsEstagios(user)) return true;
    return desligamentos.length > 0 && Number(aluno.orientador_id) === Number(user.id);
}

// Tela de aprovação (ou de novo estágio depois de um desligamento). Depois de um
// erro, volta com o que foi digitado e com as mensagens, na primeira etapa com problema.
async function renderizarAprovacao(res, aluno, desligamentos, { valores = null, erros = [], etapaInicial = 0, status = 200 } = {}) {
    const [professores, supervisores, supervisoresInternos, concedentes, pedido] = await Promise.all([
        usuariosModel.listarProfessores(),
        usuariosModel.listarSupervisores(),
        usuariosModel.listarSupervisoresInternos(),
        concedentesModel.listarParaSelecao(),
        rascunhosModel.buscarDoAluno(aluno.usuario_id),
    ]);
    // o estudante enviou a própria solicitação: o setor pode revisá-la já preenchida
    const solicitacao = pedido && pedido.enviado_em ? { id: pedido.id, enviadoEm: pedido.enviado_em } : null;
    // o estudante pode já ter informado o ano/auxílio num estágio anterior
    const campos = valores || { ...dadosEstagio.camposDoAluno(aluno), concedente_id: '', atividades_previstas: '', tipo_estagio: '', remunerado: '',
        carga_horaria: aluno.carga_horaria || 60 };
    res.status(status).render('professor_cadastro_aluno', {
        aluno, professores, supervisores, supervisoresInternos, concedentes, desligamentos, diasTrabalho: DIAS_TRABALHO,
        valores: campos, erros, etapaInicial, solicitacao,
        anosCurso: dadosEstagio.ANOS_CURSO, tiposEstagio: dadosEstagio.TIPOS_ESTAGIO,
        limiteAtividades: dadosEstagio.LIMITE_ATIVIDADES, minimoAtividades: dadosEstagio.MINIMO_ATIVIDADES, formatarDocumento,
    });
}

const ETAPAS_APROVACAO = { estagiario: 0, orientador: 1, concedente: 2, horarios: 3 };

router.get('/cadastro-aluno/:id', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno || aluno.status !== 'lista_espera') {
        setFlash(req, 'error', 'Solicitação não encontrada ou já avaliada.');
        return res.redirect('/professor/dashboard');
    }
    const desligamentos = await desligamentosModel.listar(aluno.usuario_id);
    if (!podeCadastrarEstagio(req.session.user, aluno, desligamentos)) {
        setFlash(req, 'error', desligamentos.length
            ? 'Apenas o orientador ou a gestão pode cadastrar o novo estágio.'
            : 'A aprovação de cadastros da lista de espera é feita pelo setor de estágios.');
        return res.redirect('/professor/dashboard');
    }
    return renderizarAprovacao(res, aluno, desligamentos);
});

router.post('/cadastro-aluno/:id', async (req, res) => {
    const { supervisor_id, orientador_id, carga_horaria } = req.body;
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno || aluno.status !== 'lista_espera') {
        setFlash(req, 'error', 'Solicitação não encontrada ou já avaliada.');
        return res.redirect('/professor/dashboard');
    }
    req.aluno = aluno;
    if (!conferirFormulario(req, res, `/professor/cadastro-aluno/${req.params.id}`)) return;
    const desligamentos = await desligamentosModel.listar(aluno.usuario_id);
    if (!podeCadastrarEstagio(req.session.user, aluno, desligamentos)) {
        setFlash(req, 'error', desligamentos.length
            ? 'Apenas o orientador ou a gestão pode cadastrar o novo estágio.'
            : 'A aprovação de cadastros da lista de espera é feita pelo setor de estágios.');
        return res.redirect('/professor/dashboard');
    }

    const campos = { ...dadosEstagio.lerCampos(req.body), orientador_id: orientador_id || '', supervisor_id: supervisor_id || '',
        carga_horaria: typeof carga_horaria === 'string' ? carga_horaria : '' };
    const erros = [];
    let etapaInicial = null;
    const errar = (etapa, mensagem) => {
        erros.push(mensagem);
        if (etapaInicial === null) etapaInicial = ETAPAS_APROVACAO[etapa];
    };

    // o orientador é obrigatório na aprovação: sem ele o estudante some do
    // painel dos professores comuns. O supervisor pode ser definido depois.
    if (!orientador_id) errar('orientador', 'Selecione o professor orientador para aprovar o cadastro.');
    const erroResponsaveis = await validarResponsaveis(supervisor_id, orientador_id);
    if (erroResponsaveis) errar(supervisor_id ? 'concedente' : 'orientador', erroResponsaveis);

    const complemento = await dadosEstagio.validarDadosEstagio(campos, { supervisorId: supervisor_id || null });
    complemento.erros.forEach((e) => errar(e.etapa, e.mensagem));

    const cargaHoraria = lerCargaHoraria(carga_horaria);
    if (cargaHoraria === null) errar('concedente', 'Informe a carga horária total em horas inteiras, de 1 a 9999.');

    // o quadro de horários é opcional: sem dia marcado, fica vazio
    const diasMarcados = [].concat(req.body.dias_trabalho || []).filter(Boolean);
    const { horarioTrabalho, erro: erroHorario } = diasMarcados.length
        ? validarHorarioTrabalho(diasMarcados, req.body)
        : { horarioTrabalho: {} };
    if (erroHorario) errar('horarios', erroHorario);

    const devolver = (mensagens, etapa) => renderizarAprovacao(res, aluno, desligamentos, {
        valores: { ...campos, horarioTrabalho: horarioDigitado(req.body, diasMarcados) },
        erros: mensagens, etapaInicial: etapa ?? 0, status: 422,
    });
    if (erros.length) return devolver(erros, etapaInicial);

    try {
        await alunosModel.atualizarEstagio(req.params.id, {
            status: 'em_andamento', empresa: complemento.valores.empresa, supervisorId: supervisor_id || null,
            orientadorId: orientador_id || null, cargaHoraria, horarioTrabalho, statusAnterior: 'lista_espera',
            versaoAnterior: aluno.versao_estagio, dados: complemento.valores,
        });
    } catch (e) {
        if (!e.status) throw e;
        return devolver([e.message], ETAPAS_APROVACAO.concedente);
    }
    if (complemento.valores.supervisorCpf) await professoresModel.definirCpf(supervisor_id, complemento.valores.supervisorCpf);
    // a solicitação do estudante, se houver, foi atendida
    await rascunhosModel.excluirDoAluno(aluno.usuario_id);

    // horas aproveitadas de um estágio anterior podem já cumprir a carga
    const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
    setFlash(req, 'success', 'Cadastro aprovado! O estagiário já pode registrar atividades.' + textoDoAviso(aviso));
    res.redirect('/professor/dashboard');
});

// Quadro de horários como foi digitado (para devolver ao formulário depois de um erro).
function horarioDigitado(body, dias) {
    const horario = {};
    for (const dia of dias) {
        const inicio = typeof body[`horario_inicio_${dia}`] === 'string' ? body[`horario_inicio_${dia}`] : '';
        const fim = typeof body[`horario_fim_${dia}`] === 'string' ? body[`horario_fim_${dia}`] : '';
        if (/^[1-6]$/.test(String(dia))) horario[dia] = { inicio, fim };
    }
    return horario;
}

// ── Arquivados ────────────────────────────────────────────────────────────
// Arquivar/desarquivar: orientador, supervisor, administrador ou setor de estágios.
// Excluir definitivamente: só admin.

// a lista de arquivados agora é a mesma tabela do dashboard, só com a flag
router.get('/arquivados', (req, res) => {
    res.redirect(veTodosOsEstagios(req.session.user)
        ? '/professor/acompanhamento?arquivados=1#estudantes'
        : '/professor/dashboard?arquivados=1');
});

// Para onde voltar depois de arquivar, desarquivar ou excluir: a lista de onde
// a ação partiu (só destinos conhecidos).
const RETORNOS_ARQUIVO = {
    acompanhamento: '/professor/acompanhamento#estudantes',
    'acompanhamento-arquivados': '/professor/acompanhamento?arquivados=1#estudantes',
    painel: '/professor/dashboard',
    'painel-arquivados': '/professor/dashboard?arquivados=1',
};
function retornoArquivo(req, padrao) {
    return RETORNOS_ARQUIVO[req.body?.voltar] || RETORNOS_ARQUIVO[padrao];
}

// Só arquiva ou desarquiva quem tem vínculo com o estudante ou papel de gestão.
async function requirePodeArquivar(req, res, next) {
    const aluno = /^[1-9]\d{0,9}$/.test(req.params.id) ? await alunosModel.buscarPorUsuarioId(req.params.id) : null;
    if (!aluno || !podeArquivar(req.session.user, aluno)) {
        setFlash(req, 'error', 'Você não pode arquivar ou desarquivar este estagiário.');
        return res.redirect('/professor/dashboard');
    }
    next();
}

// Arquivar em qualquer etapa é do setor de estágios (e do administrador);
// quem orienta arquiva só a lista de espera e o estágio encerrado.
router.post('/aluno/:id/arquivar', requirePodeArquivar, async (req, res) => {
    const gestor = veTodosOsEstagios(req.session.user);
    const voltar = retornoArquivo(req, gestor ? 'acompanhamento' : 'painel');
    const arquivado = await alunosModel.arquivar(req.params.id, gestor);
    if (!arquivado) {
        setFlash(req, 'error', 'Esse estagiário não pode ser arquivado.');
        return res.redirect(voltar);
    }
    setFlash(req, 'success', 'Estagiário arquivado com sucesso.');
    res.redirect(voltar);
});

router.post('/aluno/:id/desarquivar', requirePodeArquivar, async (req, res) => {
    await alunosModel.desarquivar(req.params.id);
    setFlash(req, 'success', 'Estagiário desarquivado com sucesso.');
    res.redirect(retornoArquivo(req, veTodosOsEstagios(req.session.user) ? 'acompanhamento-arquivados' : 'painel-arquivados'));
});

// Aviso das tarefas finais (relatório, FAC, FAPO, banca e FAA), enviado pelo
// botão do Acompanhamento: no máximo uma vez por dia para cada estudante,
// tanto pelo setor de estágios quanto pelo administrador.
router.post('/aluno/:id/aviso-conclusao', requireVisaoGeral, async (req, res) => {
    const voltar = RETORNOS_ARQUIVO.acompanhamento;
    const resultado = await enviarAvisoManual(req.params.id);
    if (resultado.ok) {
        setFlash(req, 'success', 'Aviso enviado por e-mail ao orientador, ao supervisor e ao estudante.');
    } else {
        setFlash(req, 'error', {
            hoje: 'O aviso deste estudante já foi enviado hoje. Tente novamente amanhã.',
            estado: 'O aviso só pode ser enviado para estágios com as horas cumpridas, ainda não encerrados nem arquivados.',
            falha: 'Não foi possível enviar o aviso por e-mail. Confira a configuração de e-mail e tente novamente.',
        }[resultado.motivo]);
    }
    res.redirect(voltar);
});

// Exclusão definitiva: setor de estágios e administrador, pelo Acompanhamento.
router.post('/aluno/:id/excluir', requireVisaoGeral, async (req, res) => {
    const voltar = RETORNOS_ARQUIVO['acompanhamento-arquivados'];
    const aluno = /^[1-9]\d{0,9}$/.test(req.params.id) ? await alunosModel.buscarPorUsuarioId(req.params.id) : null;
    if (aluno && !aluno.arquivado) {
        setFlash(req, 'error', 'Arquive o estagiário antes de excluí-lo.');
        return res.redirect(voltar);
    }
    const resultado = aluno
        ? await usuariosModel.excluirSeSemVinculos(Number(req.params.id))
        : { excluido: false, motivo: 'nao_encontrado' };
    if (!resultado.excluido) {
        setFlash(req, 'error', resultado.motivo === 'vinculado'
            ? 'Este estagiário possui registros ou vínculos associados e não pode ser excluído, mesmo arquivado. Remova os vínculos antes de tentar novamente.'
            : 'Estagiário não encontrado.');
        return res.redirect(voltar);
    }

    setFlash(req, 'success', 'Estagiário excluído definitivamente.');
    res.redirect(voltar);
});

// ── Lista de Professores (só admin) ──────────────────────────────────────
// req.session.user nunca aparece na própria lista (não faz sentido se
// confirmar/promover/excluir sozinho).

router.get('/usuarios', requireRole('professor'), async (req, res) => {
    res.locals.PAPEIS = PAPEIS;
    res.locals.papeisDoPerfil = papeisDoPerfil;
    // gestão de usuários: administrador e setor de estágios (lista completa para os dois)
    if (!veTodosOsEstagios(req.session.user)) {
        setFlash(req, 'error', 'Apenas administradores e servidores do setor de estágios gerenciam usuários.');
        return res.redirect('/professor/inicio');
    }
    const ehAdmin = true;

    const busca = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const solicitacoesPendentes = await usuariosModel.listarSupervisoresPendentes(ehAdmin ? '' : busca);
    if (!ehAdmin) {
        return res.render('professor_usuarios', {
            ehAdmin,
            solicitacoesPendentes,
            busca,
        });
    }

    const tipo = ['aluno', 'professor', 'servidor', 'supervisor'].includes(req.query.tipo) ? req.query.tipo : '';
    const situacao = ['ativo', 'desativado', 'pendente', 'aprovado'].includes(req.query.situacao)
        ? req.query.situacao
        : '';
    const ordenarPor = CAMPOS_ORDENACAO_USUARIOS.includes(req.query.ordenar) ? req.query.ordenar : 'nome';
    const direcao = req.query.dir === 'desc' ? 'desc' : 'asc';
    let pagina = Number.parseInt(req.query.pagina, 10);
    if (!Number.isSafeInteger(pagina) || pagina < 1) pagina = 1;
    const filtros = { busca, tipo, situacao };
    const consultar = () => usuariosModel.listarTodos({
        busca,
        tipo,
        situacao,
        ordenarPor,
        direcao,
        limite: TAMANHO_PAGINA_USUARIOS,
        offset: (pagina - 1) * TAMANHO_PAGINA_USUARIOS,
    });
    let resultado = await consultar();
    const totalPaginas = Math.max(1, Math.ceil(resultado.total / TAMANHO_PAGINA_USUARIOS));
    if (pagina > totalPaginas) {
        pagina = totalPaginas;
        resultado = await consultar();
    }
    res.render('professor_usuarios', {
        ehAdmin,
        usuarios: resultado.usuarios,
        total: resultado.total,
        solicitacoesPendentes,
        busca,
        filtros,
        ordenarPor,
        direcao,
        pagina,
        totalPaginas,
        tamanhoPagina: TAMANHO_PAGINA_USUARIOS,
        ADMIN_PRINCIPAL_EMAIL,
    });
});

// ── Cadastro e edição de usuários (administrador) ────────────────────────
function formularioUsuario(res, dados = {}) {
    res.render('professor_usuario_form', {
        cursos: CURSOS,
        PAPEIS,
        usuario: null,
        aluno: null,
        professor: null,
        // conta interna nova começa como hoje: pode orientar e supervisionar
        papeisAtuais: { admin: false, servidor: false, orientador: true, supervisor: true },
        proprio: false,
        principal: false,
        ...dados,
    });
}

// Gestão de usuários: administrador e setor de estágios. O setor de estágios não
// concede nem retira o papel de administrador e não altera contas de administrador
// (mudar o e-mail de uma delas, por exemplo, entregaria o acesso a outra pessoa).
const ehAdministrador = (user) => user.cargo === 'admin';

async function ehContaDeAdministrador(usuarioId) {
    const perfil = await professoresModel.buscarPorUsuarioId(usuarioId);
    return Boolean(perfil && perfil.cargo === 'admin');
}

async function protegerContaDeAdministrador(req, res, next) {
    if (ehAdministrador(req.session.user)) return next();
    const id = Number(req.params.id);
    if (Number.isSafeInteger(id) && id > 0 && await ehContaDeAdministrador(id)) {
        setFlash(req, 'error', 'Contas de administrador só podem ser alteradas por um administrador.');
        return res.redirect('/professor/usuarios');
    }
    next();
}

// Quem não é administrador não marca nem desmarca o papel de administrador.
function limitarPapelAdmin(req, marcados, eraAdmin) {
    if (ehAdministrador(req.session.user)) return marcados;
    if (eraAdmin) marcados.add('admin'); else marcados.delete('admin');
    return marcados;
}

router.get('/usuarios/novo', requireVisaoGeral, (req, res) => formularioUsuario(res));

async function carregarUsuarioEditado(req, res, next) {
    const id = Number(req.params.id);
    const usuario = Number.isSafeInteger(id) && id > 0 ? await usuariosModel.buscarPorId(id) : null;
    if (!usuario) {
        setFlash(req, 'error', 'Usuário não encontrado.');
        return res.redirect('/professor/usuarios');
    }
    req.usuarioEditado = usuario;
    req.alunoEditado = usuario.tipo === 'aluno' ? await alunosModel.buscarPorUsuarioId(id) : null;
    req.professorEditado = usuario.tipo === 'professor' ? await professoresModel.buscarPorUsuarioId(id) : null;
    next();
}

router.get('/usuarios/:id/editar', requireVisaoGeral, protegerContaDeAdministrador, carregarUsuarioEditado, (req, res) => {
    const usuario = req.usuarioEditado;
    formularioUsuario(res, {
        usuario,
        aluno: req.alunoEditado,
        professor: req.professorEditado,
        papeisAtuais: papeisDoPerfil(req.professorEditado),
        proprio: Number(usuario.id) === Number(req.session.user.id),
        principal: usuario.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase(),
    });
});

// Dashboard do administrador: situação de cada estudante e de cada curso.
const TAMANHO_PAGINA_ACOMPANHAMENTO = 15;
// ordenação da lista do acompanhamento; empate sempre desfeito pelo nome
const ORDENACOES_ACOMPANHAMENTO = {
    nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
    etapa: (a, b, etapas) => etapas.indexOf(a.etapa) - etapas.indexOf(b.etapa),
    horas: (a, b) => a.percentual - b.percentual,
    pendencias: (a, b) => a.pendencias.length - b.pendencias.length,
};

router.get('/acompanhamento', requireVisaoGeral, async (req, res) => {
    const { ETAPAS_ACOMPANHAMENTO, formatarHoras } = acompanhamentoModel;
    const ordenar = Object.hasOwn(ORDENACOES_ACOMPANHAMENTO, req.query.ordenar) ? req.query.ordenar : 'nome';
    const filtros = {
        q: typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '',
        curso: ehCurso(req.query.curso) ? req.query.curso : '',
        etapa: ETAPAS_ACOMPANHAMENTO.some((e) => e.chave === req.query.etapa) ? req.query.etapa : '',
        pendencias: req.query.pendencias === '1',
        arquivados: req.query.arquivados === '1',
        ordenar,
        dir: req.query.dir === 'desc' ? 'desc' : 'asc',
    };
    const todos = await acompanhamentoModel.listarEstudantes();
    // os totais consideram os estágios ativos; a lista pode trazer os arquivados
    const lista = filtros.arquivados ? await acompanhamentoModel.listarEstudantes({ arquivados: true }) : todos;
    const termo = filtros.q.toLocaleLowerCase('pt-BR');
    const filtrados = lista.filter((a) => (!termo || a.nome.toLocaleLowerCase('pt-BR').includes(termo) || a.email.toLowerCase().includes(termo))
        && (!filtros.curso || a.curso === filtros.curso)
        && (!filtros.etapa || a.etapa === filtros.etapa)
        && (!filtros.pendencias || a.pendencias.length > 0));

    const chavesEtapas = ETAPAS_ACOMPANHAMENTO.map((e) => e.chave);
    const sinal = filtros.dir === 'desc' ? -1 : 1;
    filtrados.sort((a, b) => sinal * ORDENACOES_ACOMPANHAMENTO[ordenar](a, b, chavesEtapas)
        || a.nome.localeCompare(b.nome, 'pt-BR'));

    const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANHO_PAGINA_ACOMPANHAMENTO));
    let pagina = Number.parseInt(req.query.pagina, 10);
    if (!Number.isInteger(pagina) || pagina < 1) pagina = 1;
    pagina = Math.min(pagina, totalPaginas);
    const inicio = (pagina - 1) * TAMANHO_PAGINA_ACOMPANHAMENTO;

    res.render('professor_acompanhamento', {
        resumo: acompanhamentoModel.resumir(todos),
        solicitacoesPendentes: await usuariosModel.contarSupervisoresPendentes(),
        estudantes: filtrados.slice(inicio, inicio + TAMANHO_PAGINA_ACOMPANHAMENTO),
        paginacao: { pagina, totalPaginas, total: filtrados.length, inicio, tamanho: TAMANHO_PAGINA_ACOMPANHAMENTO },
        filtros,
        etapas: ETAPAS_ACOMPANHAMENTO,
        cursos: CURSOS,
        formatarHoras,
    });
});

// ── Indicadores (administrador e setor de estágios) ──────────────────────
// Tela separada do Acompanhamento: cada aba calcula só os próprios dados.
function filtrosDosIndicadores(query) {
    const abas = indicadoresModel.ABAS.map(([chave]) => chave);
    return {
        aba: abas.includes(query.aba) ? query.aba : 'hoje',
        curso: ehCurso(query.curso) ? query.curso : '',
        periodo: /^\d{4}(?:\.[12])?$/.test(String(query.periodo || '')) ? query.periodo : '',
    };
}

router.get('/indicadores', requireVisaoGeral, async (req, res) => {
    const filtros = filtrosDosIndicadores(req.query);
    const [dados, periodos] = await Promise.all([
        indicadoresModel.carregar(filtros.aba, filtros),
        indicadoresModel.periodosDisponiveis(),
    ]);
    res.render('professor_indicadores', {
        dados, filtros, periodos, cursos: CURSOS, abas: indicadoresModel.ABAS,
        perguntasFaa: indicadoresModel.PERGUNTAS_FAA, prazoBanca: indicadoresModel.PRAZO_BANCA_DIAS,
    });
});

router.get('/indicadores/exportar.csv', requireVisaoGeral, async (req, res) => {
    const tabela = indicadoresModel.TABELAS[req.query.tabela];
    if (!Object.hasOwn(indicadoresModel.TABELAS, String(req.query.tabela)) || !tabela) return res.status(404).send('Planilha não encontrada.');
    const filtros = { ...filtrosDosIndicadores(req.query), aba: tabela.aba };
    const linhas = tabela.montar(await indicadoresModel.carregar(tabela.aba, filtros));
    const sufixo = [filtros.curso && indicadoresModel.cursoCurto(filtros.curso), filtros.periodo].filter(Boolean).join('-');
    const nome = `${req.query.tabela}${sufixo ? '-' + sufixo : ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9.-]+/g, '-');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="indicadores-${nome}.csv"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send('\uFEFF' + linhas.map((linha) => linha.map(celulaCsv).join(';')).join('\r\n'));
});

// ── Backups do banco (só administrador) ─────────────────────────────────
// Mesma pasta e formato do container de backup; ver src/services/backups.js.
const VOLTAR_BACKUPS = '/professor/administracao/backups';
const MENSAGENS_BACKUP = {
    ocupado: 'Já há um backup ou uma restauração em andamento. Tente de novo em instantes.',
    sem_pasta: 'A pasta de backups não está disponível neste servidor.',
    sem_ferramenta: 'As ferramentas do PostgreSQL (pg_dump, pg_restore, psql) não estão instaladas no servidor do sistema.',
};

router.get('/administracao/backups', requireAdmin, (req, res) => {
    res.render('professor_backups', {
        backups: backups.listar(), pasta: backups.situacaoDaPasta(), ocupado: backups.ocupado(),
        retencao: Number(process.env.BACKUP_RETENCAO_DIAS) || 14, hora: process.env.BACKUP_HORA || '03:00',
    });
});

router.post('/administracao/backups', requireAdmin, async (req, res) => {
    try {
        const criado = await backups.criar();
        setFlash(req, 'success', `Backup criado: ${criado.nome} (${criado.tamanho}).`);
    } catch (e) {
        console.error('[backups] falha ao criar backup:', e.message);
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || `Não foi possível criar o backup: ${e.message}`);
    }
    res.redirect(VOLTAR_BACKUPS);
});

router.get('/administracao/backups/:nome', requireAdmin, (req, res) => {
    const arquivo = backups.caminho(req.params.nome);
    if (!arquivo) return res.status(404).send('Backup não encontrado.');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.download(arquivo, req.params.nome);
});

router.post('/administracao/backups/:nome/restaurar', requireAdmin, async (req, res) => {
    // confirmação digitada, como no terminal: evita restaurar com um clique por engano
    if (String(req.body.confirmacao || '').trim().toUpperCase() !== 'RESTAURAR') {
        setFlash(req, 'error', 'Para restaurar, digite RESTAURAR no campo de confirmação.');
        return res.redirect(VOLTAR_BACKUPS);
    }
    try {
        const r = await backups.restaurar(req.params.nome, { aplicarMigracoes: executarMigracoes });
        setFlash(req, 'success', `Banco restaurado de ${req.params.nome}: ${r.usuarios} usuários e ${r.estagiarios} estagiários. `
            + `O estado anterior foi guardado em ${r.anterior}; para desfazer, restaure esse arquivo.`);
    } catch (e) {
        console.error('[backups] falha ao restaurar:', e.message);
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || (e.codigo ? e.message : `A restauração não foi concluída: ${e.message}`));
    }
    res.redirect(VOLTAR_BACKUPS);
});

router.post('/administracao/backups/:nome/excluir', requireAdmin, (req, res) => {
    try {
        const excluido = backups.excluir(req.params.nome);
        setFlash(req, excluido ? 'success' : 'error', excluido ? 'Backup excluído.' : 'Backup não encontrado.');
    } catch (e) {
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || e.message);
    }
    res.redirect(VOLTAR_BACKUPS);
});

router.get(['/professores', '/cadastros'], requireAdmin, (req, res) => {
    res.redirect('/professor/usuarios');
});

// ── E-mails automáticos (administrador e setor de estágios) ───────────────
router.get('/emails', requireVisaoGeral, async (req, res) => {
    const [tipos, relatorio] = await Promise.all([
        configuracoesEmailModel.listar(),
        relatorioSemanalModel.buscarConfiguracao(),
    ]);
    res.render('professor_emails', { tipos, relatorio });
});

router.post('/emails', requireVisaoGeral, async (req, res) => {
    // caixa desmarcada não é enviada pelo navegador: ausente = desligado
    const marcados = new Set([].concat(req.body.ativos || []));
    await configuracoesEmailModel.definir(
        Object.fromEntries(configuracoesEmailModel.CHAVES.map((chave) => [chave, marcados.has(chave)])),
        req.session.user.id);
    const relatorio = await relatorioSemanalModel.buscarConfiguracao();
    if (relatorio) {
        await relatorioSemanalModel.salvarConfiguracao({
            habilitado: marcados.has('relatorio_semanal'),
            diaSemana: Number(relatorio.dia_semana),
            horario: relatorio.horario,
        });
    }
    setFlash(req, 'success', 'Configuração dos e-mails automáticos salva.');
    res.redirect('/professor/emails');
});

router.get('/relatorio-semanal', requireVisaoGeral, async (req, res) => {
    const [configuracao, destinatarios] = await Promise.all([
        relatorioSemanalModel.buscarConfiguracao(),
        relatorioSemanalModel.listarDestinatarios(),
    ]);

    res.render('professor_relatorio_semanal', { configuracao, destinatarios });
});

router.post('/relatorio-semanal', requireVisaoGeral, async (req, res) => {
    const diaSemana = typeof req.body.dia_semana === 'string' && /^[0-6]$/.test(req.body.dia_semana)
        ? Number(req.body.dia_semana)
        : NaN;
    const horario = typeof req.body.horario === 'string' ? req.body.horario : '';
    const habilitado = req.body.habilitado === 'on';

    if (!Number.isInteger(diaSemana) || diaSemana < 0 || diaSemana > 6
        || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(horario)
        || Number(horario.slice(3)) % 15 !== 0) {
        setFlash(req, 'error', 'Escolha um dia da semana e um horário válido, em intervalos de 15 minutos.');
        return res.redirect('/professor/relatorio-semanal');
    }

    await relatorioSemanalModel.salvarConfiguracao({ habilitado, diaSemana, horario });
    setFlash(req, 'success', habilitado
        ? 'Relatório semanal ativado e programação salva.'
        : 'Envio semanal desativado. A programação foi salva.');
    res.redirect('/professor/relatorio-semanal');
});

router.post('/relatorio-semanal/enviar-agora', requireVisaoGeral, async (req, res) => {
    try {
        const resultado = await enviarRelatorioSemanal({ forcar: true });
        if (!resultado.enviado) {
            setFlash(req, 'success', 'Nenhum professor elegível para receber o relatório no momento.');
        } else {
            setFlash(req, 'success', `Resumo enviado em uma única mensagem para ${resultado.destinatarios} supervisor(es) em cópia oculta, com ${resultado.estudantes} estudante(s).`);
        }
    } catch (erro) {
        console.error('[professor/relatorio-semanal] erro no envio manual:', erro.message);
        const mensagem = erro.code === 'EAUTH' || erro.responseCode === 535
            ? 'O servidor de e-mail rejeitou as credenciais SMTP. Confira SMTP_USER e SMTP_PASS na aba Environment do Dokploy.'
            : 'Não foi possível enviar o relatório agora. Confira a configuração de e-mail e tente novamente.';
        setFlash(req, 'error', mensagem);
    }
    res.redirect('/professor/relatorio-semanal');
});

const lerPapeisMarcados = (body) => new Set([].concat(body.papeis || []).filter((p) => CHAVES_PAPEIS.includes(p)));
const emailValido = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 150;

// Confere as regras para os papéis de uma conta interna. Devolve a mensagem
// de erro, ou '' quando o conjunto marcado pode ser gravado.
async function validarPapeis(alvo, marcados) {
    if (marcados.size === 0) return 'Escolha ao menos um papel. Para tirar o acesso, desative a conta.';
    if (!alvo) return '';
    // um papel com estudantes ou bancas em aberto não pode ser retirado
    const atuais = papeisDoPerfil(alvo);
    const vinculos = await professoresModel.contarVinculos(alvo.usuario_id);
    if (atuais.orientador && !marcados.has('orientador') && (vinculos.orientandos || vinculos.bancas)) {
        return `${alvo.nome} ainda orienta ${vinculos.orientandos} estudante(s) e participa de ${vinculos.bancas} banca(s) em aberto. Troque os responsáveis antes de retirar o papel de orientador.`;
    }
    if (atuais.supervisor && !marcados.has('supervisor') && vinculos.supervisionados) {
        return `${alvo.nome} ainda supervisiona ${vinculos.supervisionados} estudante(s). Troque o supervisor deles antes de retirar o papel de supervisor.`;
    }
    return '';
}
const papeisComoObjeto = (marcados) => Object.fromEntries(CHAVES_PAPEIS.map((p) => [p, marcados.has(p)]));

router.post('/usuarios', requireVisaoGeral, async (req, res) => {
    const voltar = '/professor/usuarios/novo';
    // aceita também os nomes antigos de tipo: 'professor' e 'servidor' são contas internas
    const tipoInformado = req.body.tipo;
    const conta = ['professor', 'servidor', 'interno'].includes(tipoInformado) ? 'interno' : tipoInformado;
    const nome = String(req.body.nome ?? '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const { valida: matriculaValida, valor: matricula } = lerMatricula(req.body.matricula);
    const curso = typeof req.body.curso === 'string' ? req.body.curso : '';
    const empresa = String(req.body.empresa || '').trim();
    const funcao = String(req.body.funcao || '').trim();

    if (conta === 'aluno' && !matriculaValida) {
        setFlash(req, 'error', MENSAGEM_MATRICULA);
        return res.redirect(voltar);
    }
    if (!nome || nome.length > 150 || !emailValido(email)
        || !['aluno', 'interno', 'supervisor'].includes(conta)
        || (conta === 'supervisor' && (!empresa || empresa.length > 200 || !funcao || funcao.length > 150))
        || (conta === 'aluno' && !ehCurso(curso))) {
        setFlash(req, 'error', 'Confira os dados obrigatórios e o tipo de conta selecionado.');
        return res.redirect(voltar);
    }

    let papeis = {};
    if (conta === 'interno') {
        const marcados = lerPapeisMarcados(req.body);
        if (marcados.size === 0 && tipoInformado === 'servidor') marcados.add('servidor');
        if (marcados.size === 0 && tipoInformado === 'professor') { marcados.add('orientador'); marcados.add('supervisor'); }
        limitarPapelAdmin(req, marcados, false);
        const erroPapeis = await validarPapeis(null, marcados);
        if (erroPapeis) {
            setFlash(req, 'error', erroPapeis);
            return res.redirect(voltar);
        }
        papeis = papeisComoObjeto(marcados);
    }

    if (await usuariosModel.buscarPorEmail(email)) {
        setFlash(req, 'error', 'Já existe um cadastro com este e-mail.');
        return res.redirect(voltar);
    }
    if (conta === 'aluno' && matricula && await alunosModel.buscarPorMatricula(matricula)) {
        setFlash(req, 'error', 'Já existe um cadastro com esta matrícula.');
        return res.redirect(voltar);
    }

    try {
        await usuariosModel.criarContaAdministrada({ nome, email, conta, matricula, curso, empresa, funcao, papeis });
        setFlash(req, 'success', conta === 'supervisor'
            ? 'Supervisor externo cadastrado. Ele já pode entrar com a conta Google deste e-mail.'
            : 'Usuário cadastrado com sucesso.');
        return res.redirect('/professor/usuarios');
    } catch (err) {
        console.error('[professor/usuarios] erro ao cadastrar usuário:', err.message);
        setFlash(req, 'error', err.code === '23505'
            ? 'O e-mail ou a matrícula já está em uso.'
            : 'Não foi possível cadastrar o usuário. Verifique os dados e tente novamente.');
        return res.redirect(voltar);
    }
});

// Edição: nome e e-mail de qualquer conta, mais os dados do tipo dela
// (estudante: matrícula e curso; interna: papéis; supervisor externo: empresa e função).
router.post('/usuarios/:id', requireVisaoGeral, protegerContaDeAdministrador, carregarUsuarioEditado, async (req, res) => {
    const usuario = req.usuarioEditado;
    const aluno = req.alunoEditado;
    const professor = req.professorEditado;
    const voltar = `/professor/usuarios/${usuario.id}/editar`;
    const erro = (mensagem) => { setFlash(req, 'error', mensagem); return res.redirect(voltar); };

    const nome = String(req.body.nome ?? '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    if (!nome || nome.length > 150 || !emailValido(email)) return erro('Informe o nome completo e um e-mail válido.');
    const mesmoEmail = await usuariosModel.buscarPorEmail(email);
    if (mesmoEmail && Number(mesmoEmail.id) !== Number(usuario.id)) return erro('Já existe um cadastro com este e-mail.');

    const proprio = Number(usuario.id) === Number(req.session.user.id);
    const externo = professor && professor.cargo === 'supervisor';
    let matricula = null; let curso = ''; let marcados = null; let empresa = ''; let funcao = '';

    if (aluno) {
        const lida = lerMatricula(req.body.matricula);
        if (!lida.valida) return erro(MENSAGEM_MATRICULA);
        matricula = lida.valor;
        curso = typeof req.body.curso === 'string' ? req.body.curso : '';
        if (!ehCurso(curso)) return erro('Selecione um curso.');
        const mesmaMatricula = matricula ? await alunosModel.buscarPorMatricula(matricula) : null;
        if (mesmaMatricula && Number(mesmaMatricula.usuario_id) !== Number(usuario.id)) return erro('Já existe um cadastro com esta matrícula.');
    } else if (externo) {
        empresa = String(req.body.empresa || '').trim();
        funcao = String(req.body.funcao || '').trim();
        if (!empresa || empresa.length > 200 || !funcao || funcao.length > 150) return erro('Informe a empresa e o cargo ou função do supervisor.');
    } else if (professor && !proprio) {
        // ninguém altera os próprios papéis; o administrador principal nunca perde o de administrador
        marcados = limitarPapelAdmin(req, lerPapeisMarcados(req.body), professor.cargo === 'admin');
        if (usuario.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase()) marcados.add('admin');
        const erroPapeis = await validarPapeis(professor, marcados);
        if (erroPapeis) return erro(erroPapeis);
    }

    try {
        await usuariosModel.atualizarDadosAdmin(usuario.id, nome, email);
        if (aluno) {
            await alunosModel.atualizarMatricula(usuario.id, matricula);
            await alunosModel.atualizarCurso(usuario.id, curso);
        }
        if (externo) await professoresModel.atualizarDadosExternos(usuario.id, empresa, funcao);
        if (marcados) await professoresModel.definirPapeis(usuario.id, papeisComoObjeto(marcados));
    } catch (err) {
        console.error('[professor/usuarios] erro ao editar usuário:', err.message);
        return erro(err.code === '23505' ? 'O e-mail ou a matrícula já está em uso.' : 'Não foi possível salvar as alterações. Tente novamente.');
    }
    setFlash(req, 'success', `Dados de ${nome} atualizados.`);
    res.redirect('/professor/usuarios');
});

async function aprovarSupervisorExterno(req, res) {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || id === Number(req.session.user.id)) {
        setFlash(req, 'error', 'Você não pode aprovar a própria solicitação.');
        return res.redirect('/professor/usuarios');
    }
    const aprovado = await professoresModel.aprovarSupervisor(id);
    setFlash(req, aprovado ? 'success' : 'error', aprovado
        ? 'Supervisor externo aprovado.'
        : 'Solicitação não encontrada ou já aprovada.');
    res.redirect('/professor/usuarios');
}

// Liberar o acesso de um supervisor externo: administrador e setor de estágios.
router.post('/usuarios/:id/aprovar', requireVisaoGeral, aprovarSupervisorExterno);
router.post('/supervisores/:id/aprovar', requireVisaoGeral, aprovarSupervisorExterno);

router.post('/usuarios/:id/ativo', requireVisaoGeral, protegerContaDeAdministrador, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        setFlash(req, 'error', 'Usuário inválido.');
        return res.redirect('/professor/usuarios');
    }
    if (id === Number(req.session.user.id)) {
        setFlash(req, 'error', 'Você não pode desativar sua própria conta.');
        return res.redirect('/professor/usuarios');
    }
    const alvo = await usuariosModel.buscarPorId(id);
    if (!alvo) {
        setFlash(req, 'error', 'Usuário não encontrado.');
        return res.redirect('/professor/usuarios');
    }
    if (alvo.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase()) {
        setFlash(req, 'error', 'A conta do administrador principal não pode ser desativada.');
        return res.redirect('/professor/usuarios');
    }
    if (req.body.ativo !== 'true' && req.body.ativo !== 'false') {
        setFlash(req, 'error', 'Estado de ativação inválido.');
        return res.redirect('/professor/usuarios');
    }
    const ativo = req.body.ativo === 'true';
    await usuariosModel.definirAtivo(id, ativo);
    setFlash(req, 'success', ativo ? 'Usuário ativado.' : 'Usuário desativado. As sessões abertas serão encerradas.');
    res.redirect('/professor/usuarios');
});

router.post('/usuarios/:id/excluir', requireVisaoGeral, protegerContaDeAdministrador, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        setFlash(req, 'error', 'Usuário inválido.');
        return res.redirect('/professor/usuarios');
    }
    if (id === Number(req.session.user.id)) {
        setFlash(req, 'error', 'Você não pode excluir sua própria conta.');
        return res.redirect('/professor/usuarios');
    }
    const alvo = await usuariosModel.buscarPorId(id);
    if (!alvo) {
        setFlash(req, 'error', 'Usuário não encontrado.');
        return res.redirect('/professor/usuarios');
    }
    if (alvo.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase()) {
        setFlash(req, 'error', 'A conta do administrador principal não pode ser excluída.');
        return res.redirect('/professor/usuarios');
    }

    const resultado = await usuariosModel.excluirSeSemVinculos(id);
    if (!resultado.excluido) {
        setFlash(req, 'error', resultado.motivo === 'vinculado'
            ? 'Este usuário tem vínculo com estágios (orientação, supervisão, atividades, fichas, bancas ou outros registros) e não pode ser excluído. Desative a conta para bloquear o acesso.'
            : 'Usuário não encontrado.');
        return res.redirect('/professor/usuarios');
    }
    setFlash(req, 'success', 'Usuário excluído com sucesso.');
    res.redirect('/professor/usuarios');
});

// Troca só os papéis de uma conta interna (a edição completa fica em /usuarios/:id).
router.post('/usuarios/:id/papeis', requireVisaoGeral, protegerContaDeAdministrador, async (req, res) => {
    const id = Number(req.params.id);
    const voltar = '/professor/usuarios';
    const alvo = Number.isSafeInteger(id) ? await professoresModel.buscarPorUsuarioId(id) : null;
    if (!alvo || alvo.cargo === 'supervisor') {
        setFlash(req, 'error', 'Os papéis só podem ser definidos para contas internas (professores e servidores).');
        return res.redirect(voltar);
    }
    if (id === Number(req.session.user.id)) {
        setFlash(req, 'error', 'Você não pode alterar os próprios papéis.');
        return res.redirect(voltar);
    }
    const marcados = limitarPapelAdmin(req, lerPapeisMarcados(req.body), alvo.cargo === 'admin');
    if (alvo.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase()) marcados.add('admin');
    const erroPapeis = await validarPapeis(alvo, marcados);
    if (erroPapeis) {
        setFlash(req, 'error', erroPapeis);
        return res.redirect(voltar);
    }
    await professoresModel.definirPapeis(id, papeisComoObjeto(marcados));
    const nomes = PAPEIS.filter((p) => marcados.has(p.chave)).map((p) => p.rotulo).join(', ');
    setFlash(req, 'success', `Papéis de ${alvo.nome} atualizados: ${nomes}.`);
    res.redirect(voltar);
});

router.post('/professores/:id/cargo', requireAdmin, async (req, res) => {
    if (Number(req.params.id) === req.session.user.id) {
        return res.redirect('/professor/usuarios');
    }
    const cargo = req.body.cargo === 'admin' ? 'admin' : 'comum';
    if (!await professoresModel.definirCargo(req.params.id, cargo)) {
        setFlash(req, 'error', 'O cargo deste usuário não pode ser alterado por esta tela.');
        return res.redirect('/professor/usuarios');
    }
    setFlash(req, 'success', 'Cargo atualizado com sucesso.');
    res.redirect('/professor/usuarios');
});

module.exports = router;
