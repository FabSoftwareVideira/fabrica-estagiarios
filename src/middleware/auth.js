// Middlewares de autenticação e autorização baseados em sessão.
// req.session.user = { id, nome, email, tipo, cargo? } é preenchido em
// src/routes/auth.js após login local (e-mail + senha).

const alunosModel = require('../models/alunos');
const desligamentosModel = require('../models/desligamentos');
const rascunhosEstagioModel = require('../models/estagiosRascunhos');
const usuariosModel = require('../models/usuarios');
const notificacoes = require('../services/notificacoes');
const { estagioStatus } = require('../config/status');
const { etapasDoEstagio } = require('../utils/etapasEstagio');
const { montarTour } = require('../utils/tour');
const { versao } = require('../utils/versao');
const { papeisDoPerfil, temAlunosProprios, veTodosOsEstagios } = require('../config/papeis');

// Estudante que nunca teve um estágio aprovado: só vê o próprio cadastro. Quem
// voltou à lista de espera por um desligamento continua com o histórico e as fichas.
async function aguardandoAprovacao(aluno) {
    return aluno.status === 'lista_espera' && (await desligamentosModel.listar(aluno.usuario_id)).length === 0;
}

// Usuário com papéis, a partir de usuariosModel.buscarAcessoPorId. É o mesmo
// objeto das telas (req.session.user) e do servidor MCP (src/mcp/rotas.js).
function usuarioDoAcesso(acesso) {
    return {
        id: acesso.id,
        tipo: acesso.tipo,
        nome: acesso.nome,
        email: acesso.email,
        cargo: acesso.cargo || null,
        papeis: papeisDoPerfil(acesso),
        supervisorAprovado: acesso.supervisor_aprovado ?? true,
        avatarEmoji: acesso.avatar_emoji || null,
        // versão do tour guiado já vista (src/utils/tour.js)
        tourVersao: Number.isInteger(acesso.tour_versao) ? acesso.tour_versao : null,
    };
}

async function attachUser(req, res, next) {
    res.locals.versaoSistema = versao; // rodapé
    if (req.session.user) {
        try {
            const acesso = await usuariosModel.buscarAcessoPorId(req.session.user.id);
            if (!acesso || !acesso.ativo) {
                return req.session.destroy((erro) => {
                    if (erro) return next(erro);
                    res.status(403).render('acesso_desativado');
                });
            }

            // o id da sessão não muda: só os dados e os papéis são recarregados
            const { id: _id, ...dados } = usuarioDoAcesso(acesso);
            Object.assign(req.session.user, dados);
        } catch (erro) {
            return next(erro);
        }
    }

    res.locals.user = req.session.user || null;
    res.locals.flash = req.session.flash || null;
    res.locals.currentPath = req.path;
    res.locals.currentTab = req.query.aba || null;
    // Breadcrumbs. A raiz é a tela inicial da pessoa; administrador não vira
    // raiz das telas de alunos e fichas, que ficam separadas da Administração.
    res.locals.raizNav = (usuario) => {
        if (!usuario) return { texto: 'Início', href: '/' };
        if (usuario.tipo === 'aluno') {
            return res.locals.estudantePendente ? { texto: 'Meu cadastro', href: '/aluno/aguardando' } : { texto: 'Início', href: '/aluno/dashboard' };
        }
        if (usuario.cargo === 'supervisor') return { texto: 'Supervisionados', href: '/professor/dashboard' };
        return { texto: 'Início', href: '/professor/inicio' };
    };
    // De onde se chega a um estudante: a própria lista (quem orienta ou
    // supervisiona) ou o acompanhamento (quem só acompanha todos).
    res.locals.listaAlunosNav = (usuario) => {
        if (usuario && usuario.cargo === 'supervisor') return { texto: 'Supervisionados', href: '/professor/dashboard' };
        if (temAlunosProprios(usuario)) return { texto: 'Estagiários', href: '/professor/dashboard' };
        return { texto: 'Acompanhamento', href: '/professor/acompanhamento' };
    };
    // tour guiado: montado na hora de desenhar o rodapé, quando já se sabe se o
    // estudante aguarda aprovação (estudantePendente é calculado mais abaixo)
    res.locals.tourDaPagina = () => montarTour(req.session.user, {
        estudantePendente: res.locals.estudantePendente,
        assistentes: Boolean(req.app.locals.mcpPodeConectar && req.app.locals.mcpPodeConectar(req.session.user)),
        caminho: req.path,
        pedido: req.query.tour === '1',
    });
    res.locals.estagioStatus = estagioStatus;
    res.locals.etapasDoEstagio = etapasDoEstagio;
    // Desligamento ainda pendente: cancela quem desligou, o administrador ou o setor de estágios.
    // Quem só supervisionava deixa de ver a ficha do estudante depois do desligamento.
    res.locals.podeCancelarDesligamento = (usuario, aluno) => Boolean(usuario && aluno && aluno.desligamento_id)
        && (veTodosOsEstagios(usuario) || Number(aluno.desligamento_supervisor_id) === Number(usuario.id));
    res.locals.podeAbrirEstudante = (usuario, aluno) => !aluno.desligamento_id || veTodosOsEstagios(usuario)
        || Number(aluno.orientador_id) === Number(usuario.id);
    res.locals.alunoEncerrado = false;
    delete req.session.flash;

    // usado pelo header pra só mostrar "Nova Atividade" quando o estágio
    // estiver em andamento (a checagem que vale de verdade é o middleware
    // requireEmAndamento nas rotas — isso aqui é só pra não exibir link morto)
    res.locals.estudantePendente = false;
    if (req.session.user && req.session.user.tipo === 'aluno') {
        try {
            const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
            res.locals.alunoStatus = aluno ? aluno.status : null;
            res.locals.alunoEncerrado = Boolean(aluno && aluno.encerrado_em);
            // só para o menu; quem bloqueia as rotas é requireEstagioAprovado
            res.locals.estudantePendente = !aluno || await aguardandoAprovacao(aluno);
        } catch (err) {
            res.locals.alunoStatus = null;
        }
    }

    // destaque dos estágios enviados pelos estudantes, para quem aprova todos
    const aprovaTodos = req.session.user && req.session.user.tipo === 'professor' && veTodosOsEstagios(req.session.user);
    res.locals.estagiosParaAprovar = aprovaTodos && req.method === 'GET' ? await rascunhosEstagioModel.contarSolicitacoes() : 0;

    // sino: só para quem já usa o sistema (não para quem aguarda aprovação)
    const usaSino = req.session.user && req.method === 'GET' && !res.locals.estudantePendente
        && !(req.session.user.cargo === 'supervisor' && !req.session.user.supervisorAprovado);
    res.locals.notificacoes = usaSino ? await notificacoes.resumo(req.session.user) : null;

    next();
}

function requireAuth(req, res, next) {
    if (!req.session.user) {
        return res.redirect('/login');
    }
    next();
}

// role-based access control: cada "tipo" de conta (a "key" aluno/professor)
// só acessa as rotas montadas com o requireRole correspondente.
function requireRole(tipo) {
    return (req, res, next) => {
        if (!req.session.user) {
            return res.redirect('/login');
        }
        if (req.session.user.tipo !== tipo) {
            return res.redirect(
                req.session.user.tipo === 'professor' ? '/professor/dashboard' : '/aluno/dashboard'
            );
        }
        next();
    };
}

// só libera quem é professor E tem cargo "admin" (ex.: gerenciar Lista de Professores)
function requireAdmin(req, res, next) {
    if (!req.session.user || req.session.user.tipo !== 'professor') {
        return res.redirect('/login');
    }
    if (req.session.user.cargo !== 'admin') {
        setFlash(req, 'error', 'Apenas administradores têm acesso a essa área.');
        return res.redirect('/professor/dashboard');
    }
    next();
}

// Só deixa passar quando o estágio pode receber alterações.
async function requireEmAndamento(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);

    if (!aluno || aluno.status !== 'em_andamento' || aluno.arquivado || aluno.encerrado_em) {
        setFlash(req, 'error', 'Você só pode registrar ou alterar atividades enquanto o estágio estiver em andamento e não estiver arquivado ou encerrado.');
        return res.redirect('/aluno/dashboard');
    }

    req.aluno = aluno;
    next();
}

// Conta sem cadastro de estudante (de quando entrar já criava a conta): sai da
// conta e vai para o primeiro cadastro, como quem entra pela primeira vez.
async function requireAlunoCompleto(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (!aluno) {
        await iniciarCadastro(req, await usuariosModel.buscarPorId(req.session.user.id));
        return res.redirect('/cadastro');
    }
    req.aluno = aluno;
    next();
}

// Nada de painel, atividades ou fichas antes da aprovação do primeiro estágio.
async function requireEstagioAprovado(req, res, next) {
    if (await aguardandoAprovacao(req.aluno)) return res.redirect('/aluno/aguardando');
    next();
}

// bloqueia o professor até ele confirmar/editar o nome completo (o GitHub
// pode ter devolvido só o primeiro nome/login no login inicial)
async function requireNomeConfirmado(req, res, next) {
    const usuario = await usuariosModel.buscarPorId(req.session.user.id);
    if (!usuario || !usuario.nome_confirmado) {
        return res.redirect('/professor/completar-cadastro');
    }
    next();
}

// Login: troca o identificador da sessão antes de gravar o usuário, para que
// um identificador conhecido antes da autenticação não passe a valer depois.
function iniciarSessao(req, user) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((erro) => {
            if (erro) return reject(erro);
            req.session.user = user;
            resolve();
        });
    });
}

// Login de quem não tem cadastro: a sessão não tem usuário, só os dados do
// Google, e dá acesso apenas a /cadastro.
function iniciarCadastro(req, conta) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((erro) => {
            if (erro) return reject(erro);
            req.session.novoEstudante = {
                usuarioId: conta.id || null, nome: conta.nome, email: conta.email,
                googleId: conta.google_id || null, avatarUrl: conta.avatar_url || null,
            };
            resolve();
        });
    });
}

function setFlash(req, type, message) {
    req.session.flash = { type, message };
}

module.exports = {
    attachUser,
    usuarioDoAcesso,
    requireAuth,
    requireRole,
    requireAdmin,
    requireEmAndamento,
    requireAlunoCompleto,
    requireEstagioAprovado,
    aguardandoAprovacao,
    requireNomeConfirmado,
    setFlash,
    iniciarSessao,
    iniciarCadastro,
};
