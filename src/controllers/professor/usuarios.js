// Lista, cadastro e edição de usuários (administrador e setor de estágios).
const { setFlash } = require('../../middleware/auth');
const alunosModel = require('../../models/alunos');
const usuariosModel = require('../../models/usuarios');
const professoresModel = require('../../models/professores');
const { ADMIN_PRINCIPAL_EMAIL } = require('../../config/constants');
const { CURSOS, ehCurso } = require('../../config/cursos');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../../utils/matricula');
const { PAPEIS, papeisDoPerfil } = require('../../config/papeis');
const { emailValido } = require('../../utils/identificadores');
const {
    lerPapeisMarcados, validarPapeis, papeisComoObjeto, limitarPapelAdmin, papeisPermitidos,
    emailReservado, MENSAGEM_EMAIL_RESERVADO,
} = require('../../services/papeisDaConta');

const TAMANHO_PAGINA_USUARIOS = 10;

const CAMPOS_ORDENACAO_USUARIOS = ['nome', 'email', 'tipo', 'situacao', 'criado_em'];

async function listar(req, res) {
    res.locals.PAPEIS = PAPEIS;
    res.locals.papeisDoPerfil = papeisDoPerfil;
    const busca = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const solicitacoesPendentes = await usuariosModel.listarSupervisoresPendentes('');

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
        ehAdmin: true,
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
}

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

function novo(req, res) {
    return formularioUsuario(res);
}

function editar(req, res) {
    const usuario = req.usuarioEditado;
    formularioUsuario(res, {
        usuario,
        aluno: req.alunoEditado,
        professor: req.professorEditado,
        papeisAtuais: papeisDoPerfil(req.professorEditado),
        proprio: Number(usuario.id) === Number(req.session.user.id),
        principal: usuario.email.toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase(),
    });
}

async function criar(req, res) {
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

    if (emailReservado(req.session.user, email)) {
        setFlash(req, 'error', MENSAGEM_EMAIL_RESERVADO);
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
}

// Edição: nome e e-mail de qualquer conta, mais os dados do tipo dela
// (estudante: matrícula e curso; interna: papéis; supervisor externo: empresa e função).
async function atualizar(req, res) {
    const usuario = req.usuarioEditado;
    const aluno = req.alunoEditado;
    const professor = req.professorEditado;
    const voltar = `/professor/usuarios/${usuario.id}/editar`;
    const erro = (mensagem) => { setFlash(req, 'error', mensagem); return res.redirect(voltar); };

    const nome = String(req.body.nome ?? '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    if (!nome || nome.length > 150 || !emailValido(email)) return erro('Informe o nome completo e um e-mail válido.');
    if (emailReservado(req.session.user, email, usuario.email)) return erro(MENSAGEM_EMAIL_RESERVADO);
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
        marcados = papeisPermitidos(req, professor);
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
}

module.exports = { listar, novo, editar, criar, atualizar };
