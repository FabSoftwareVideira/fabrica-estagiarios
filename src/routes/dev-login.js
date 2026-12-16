const express = require('express');

const usuariosModel = require('../models/usuarios');
const professoresModel = require('../models/professores');
const { DOMINIO_PROFESSOR } = require('../config/constants');
const alunosModel = require('../models/alunos');
const { iniciarSessao, iniciarCadastro } = require('../middleware/auth');

const router = express.Router();

// Só funciona com APP_ENV=development declarado. Em qualquer outro ambiente,
// inclusive com a variável ausente, a rota responde 404 e NÃO autentica ninguém.
function apenasDev(req, res, next) {
    if (process.env.APP_ENV !== 'development') {
        return res.status(404).send('Not Found');
    }
    next();
}

// Usuários fake usados só em dev. O e-mail do professor termina com
// DOMINIO_PROFESSOR para cair na regra de "tipo por e-mail".
const USUARIOS_DEV = {
    professor: {
        nome: 'Professor de Teste',
        email: `professor.dev${DOMINIO_PROFESSOR}`,
        googleId: 'dev-google-professor',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'comum',
    },
    professorAdmin: {
        nome: 'Professor Admin de Teste',
        email: `professor.admin.dev${DOMINIO_PROFESSOR}`,
        googleId: 'dev-google-professor-admin',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'admin',
    },
    servidor: {
        nome: 'Servidor de Teste',
        email: `servidor.dev${DOMINIO_PROFESSOR}`,
        googleId: 'dev-google-servidor',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'comum',
        papeis: { admin: false, servidor: true, orientador: false, supervisor: false },
    },
    aluno: {
        nome: 'Aluno de Teste',
        email: 'aluno.dev@exemplo.com',
        googleId: 'dev-google-aluno',
        avatarUrl: null,
        tipo: 'aluno',
    },
    supervisorSeed: {
        nome: 'Marina Supervisora de Teste',
        email: 'supervisora1@example.test',
        googleId: 'dev-google-supervisora-seed',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'comum',
    },
    supervisorExternoSeed: {
        nome: 'Alex Supervisor Externo de Teste',
        email: 'supervisor.externo@example.test',
        googleId: 'dev-google-supervisor-externo-seed',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'supervisor',
    },
    orientadorSeed: {
        nome: 'Carlos Orientador de Teste',
        email: 'orientador1@example.test',
        googleId: 'dev-google-orientador-seed',
        avatarUrl: null,
        tipo: 'professor',
        cargo: 'comum',
    },
    alunoSeed: {
        nome: 'Estudante de Teste 04',
        email: 'estudante04@example.test',
        googleId: 'dev-google-aluno-seed',
        avatarUrl: null,
        tipo: 'aluno',
    },

    // do seed dev: estudante na lista de espera, que cadastra o estágio em /aluno/estagio
    alunoListaEsperaSeed: {
        nome: 'Estudante de Teste 01',
        email: 'estudante01@example.test',
        googleId: 'dev-google-aluno-lista-espera-seed',
        avatarUrl: null,
        tipo: 'aluno',
    },

    alunoTesteSeed: {
        nome: 'Aluno de Teste',
        email: 'aluno.dev@exemplo.com',
        googleId: 'dev-google-aluno-seed',
        avatarUrl: null,
        tipo: 'aluno',
    },
};

async function entrarComo(tipo, req, res) {
    const dados = USUARIOS_DEV[tipo];

    // 1) acha ou cria o usuário
    let usuario = await usuariosModel.buscarPorEmail(dados.email);
    if (usuario && !usuario.ativo) {
        return res.status(403).send('Esta conta de desenvolvimento foi desativada.');
    }
    if (!usuario) {
        usuario = await usuariosModel.criar({
            nome: dados.nome,
            email: dados.email,
            tipo: dados.tipo,
            githubId: null,
            googleId: dados.googleId,
            avatarUrl: dados.avatarUrl,
            nomeConfirmado: true,
        });
    }

    // 2) garante a linha na tabela específica (professores)
    if (dados.tipo === 'professor') {
        const existente = await professoresModel.buscarPorUsuarioId(usuario.id);
        if (!existente) {
            await professoresModel.criar({
                usuarioId: usuario.id,
                cargo: dados.cargo,
                aprovado: true,
            });
        } else if (existente.cargo !== dados.cargo) {
            if (dados.cargo === 'supervisor') {
                throw new Error('A conta de teste de supervisor externo já existe com outro cargo. Reexecute o seed dev para corrigi-la.');
            }
            await professoresModel.definirCargo(usuario.id, dados.cargo);
        }
        if (dados.papeis) await professoresModel.definirPapeis(usuario.id, dados.papeis);
    }

    // 3) grava na sessão (mesmo formato usado pelo middleware/auth.js)
    const usuarioAtualizado = await usuariosModel.buscarPorId(usuario.id);
    await iniciarSessao(req, {
        id: usuarioAtualizado.id,
        nome: usuarioAtualizado.nome,
        email: usuarioAtualizado.email,
        tipo: usuarioAtualizado.tipo,
        avatarEmoji: usuarioAtualizado.avatar_emoji || null,
    });

    if (usuarioAtualizado.tipo === 'professor') {
        const prof = await professoresModel.buscarPorUsuarioId(usuarioAtualizado.id);
        req.session.user.cargo = prof ? prof.cargo : 'comum';
        req.session.user.supervisorAprovado = prof ? prof.aprovado : true;
        return res.redirect('/professor/inicio');
    }

    const aluno = await alunosModel.buscarPorUsuarioId(usuarioAtualizado.id);
    return res.redirect(aluno && aluno.status === 'lista_espera' ? '/aluno/estagio' : '/aluno/dashboard');
}

// Como "Iniciar meu estágio" com uma conta Google ainda sem cadastro: abre a
// ficha em /cadastro. ?email=nome@example.test escolhe a conta simulada.
const EMAIL_NOVO_ESTUDANTE = /^[a-z0-9._-]{1,40}@example\.test$/;
async function novoEstudante(req, res) {
    const email = String(req.query.email || 'novo.estudante@example.test').trim().toLowerCase();
    if (!EMAIL_NOVO_ESTUDANTE.test(email)) return res.status(400).send('Use um e-mail @example.test.');
    const conta = await usuariosModel.buscarPorEmail(email);
    // conta que já enviou o cadastro entra normalmente
    if (conta && await alunosModel.buscarPorUsuarioId(conta.id)) {
        await iniciarSessao(req, { id: conta.id, nome: conta.nome, email: conta.email, tipo: conta.tipo, avatarEmoji: conta.avatar_emoji || null });
        return res.redirect('/aluno/dashboard');
    }
    await iniciarCadastro(req, conta || { nome: 'Novo Estudante de Teste', email });
    res.redirect('/cadastro');
}

router.get('/professor', apenasDev, (req, res) => entrarComo('professor', req, res));
router.get('/professor-admin', apenasDev, (req, res) => entrarComo('professorAdmin', req, res));
router.get('/servidor', apenasDev, (req, res) => entrarComo('servidor', req, res));
router.get('/aluno', apenasDev, (req, res) => entrarComo('aluno', req, res));
router.get('/supervisor-seed', apenasDev, (req, res) => entrarComo('supervisorSeed', req, res));
router.get('/supervisor-externo-seed', apenasDev, (req, res) => entrarComo('supervisorExternoSeed', req, res));
router.get('/orientador-seed', apenasDev, (req, res) => entrarComo('orientadorSeed', req, res));
router.get('/aluno-seed', apenasDev, (req, res) => entrarComo('alunoSeed', req, res));
router.get('/aluno-lista-espera-seed', apenasDev, (req, res) => entrarComo('alunoListaEsperaSeed', req, res));
router.get('/novo-estudante', apenasDev, novoEstudante);
router.get('/aluno-teste-seed', apenasDev, (req, res) => entrarComo('alunoTesteSeed', req, res));

module.exports = router;
