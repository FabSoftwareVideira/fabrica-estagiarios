// Guardas da área /professor (professores, servidores, administradores e supervisores externos).
const { setFlash } = require('./auth');
const alunosModel = require('../models/alunos');
const usuariosModel = require('../models/usuarios');
const professoresModel = require('../models/professores');
const { papeisDoPerfil, veTodosOsEstagios } = require('../config/papeis');
const { idNaUrlValido } = require('../utils/identificadores');
const { ehAdministrador } = require('../services/papeisDaConta');

// Rotas do setor de estágios: administradores e servidores.
function exigirSetor(mensagem, destino = '/professor/inicio') {
    return (req, res, next) => {
        if (veTodosOsEstagios(req.session.user)) return next();
        setFlash(req, 'error', mensagem);
        return res.redirect(destino);
    };
}

const requireVisaoGeral = exigirSetor(
    'Apenas administradores e servidores do setor de estágios têm acesso a essa área.', '/professor/dashboard');

// Identificadores na URL (/aluno/:id, /usuarios/:id, ...): só inteiros positivos
// que cabem na coluna. O resto é página inexistente, não erro do banco.
const ROTAS_COM_ID = /^\/(?:aluno|cadastro-aluno|usuarios|supervisores|professores)\/([^/]+)(?:\/atividade\/([^/]+))?/;
function validarIdsDaUrl(req, res, next) {
    const partes = req.path.match(ROTAS_COM_ID);
    if (!partes || partes[1] === 'novo') return next();
    if (idNaUrlValido(partes[1]) && (partes[2] === undefined || idNaUrlValido(partes[2]))) return next();
    return res.status(404).render('404');
}

// Recarrega os papéis a cada requisição e limita o supervisor externo às telas dele:
// para essa conta, tudo o que não está na lista abaixo é negado.
async function carregarPerfil(req, res, next) {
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

async function ehContaDeAdministrador(usuarioId) {
    const perfil = await professoresModel.buscarPorUsuarioId(usuarioId);
    return Boolean(perfil && perfil.cargo === 'admin');
}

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

module.exports = {
    requireVisaoGeral,
    exigirSetor,
    validarIdsDaUrl,
    carregarPerfil,
    protegerContaDeAdministrador,
    carregarUsuarioEditado,
};
