// Tela do estagiário e dados cadastrais dele.
const { setFlash } = require('../../middleware/auth');
const alunosModel = require('../../models/alunos');
const atividadesModel = require('../../models/atividades');
const desligamentosModel = require('../../models/desligamentos');
const concedentesModel = require('../../models/concedentes');
const dadosEstagio = require('../../utils/dadosEstagio');
const { formatarDocumento } = require('../../utils/documento');
const usuariosModel = require('../../models/usuarios');
const faasModel = require('../../models/faas');
const faposModel = require('../../models/fapos');
const fichasRascunhosModel = require('../../models/fichasRascunhos');
const relatoriosModel = require('../../models/relatorios');
const { SITUACOES_RELATORIO } = require('../../config/relatorio');
const facsModel = require('../../models/facs');
const faresModel = require('../../models/fares');
const { DIAS_TRABALHO } = require('../../utils/horarioTrabalho');
const { CURSOS, ehCurso } = require('../../config/cursos');
const bancasModel = require('../../models/bancas');
const configuracaoSipac = require('../../models/configuracaoSipac');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../../utils/matricula');
const { veTodosOsEstagios } = require('../../config/papeis');
const { podeVerAluno, podeAlterarCurso } = require('../../utils/acessoAluno');
const { emailValido } = require('../../utils/identificadores');
const { emailReservado, MENSAGEM_EMAIL_RESERVADO } = require('../../services/papeisDaConta');

async function detalhar(req, res) {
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
        // campos do estágio (Editar estágio); o CPF já cadastrado só aparece para o setor
        camposEstagio: {
            ...dadosEstagio.camposDoAluno(aluno),
            ...(veTodosOsEstagios(req.session.user) ? {} : { supervisor_cpf: '' }),
        },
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
        // instruções do setor para publicar a ata no SIPAC (só depois da ata concluída)
        sipac: encerrado ? {
            ...await configuracaoSipac.buscar(),
            endereco: configuracaoSipac.ENDERECO, caminho: configuracaoSipac.CAMINHO,
            assunto: configuracaoSipac.assuntoDetalhado(aluno),
        } : null,
        bancaRealizada: req.session.user.cargo === 'supervisor'
            ? (await bancasModel.buscarPorAluno(aluno.usuario_id))?.situacao === 'realizada'
            : banca?.situacao === 'realizada',
        desligamentos: (ehOrientador || veTodosOsEstagios(req.session.user))
            ? await desligamentosModel.listar(aluno.usuario_id) : [],
        cursos: CURSOS,
        aba: typeof req.query.aba === 'string' ? req.query.aba : '',
    });
}

// Dados cadastrais do estudante (nome, e-mail, matrícula e curso): administrador
// e setor de estágios. Preferências pessoais, como o avatar, ficam com o estudante.
async function atualizarDados(req, res) {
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
    if (emailReservado(req.session.user, email, aluno.email)) return erro(MENSAGEM_EMAIL_RESERVADO);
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
}

async function atualizarCurso(req, res) {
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
}

module.exports = { detalhar, atualizarDados, atualizarCurso };
