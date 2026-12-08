// Página de notificações e os cliques do sino.
const modelo = require('../../models/notificacoes');
const notificacoes = require('../../services/notificacoes');
const { idNaUrlValido } = require('../../utils/identificadores');

async function listar(req, res) {
    res.render('notificacoes', { lista: await notificacoes.listar(req.session.user, 100), dias: modelo.DIAS_GUARDADAS });
}

// Marca como lida e leva à tela do assunto.
async function abrir(req, res) {
    const n = idNaUrlValido(req.params.id) ? await modelo.abrir(req.params.id, req.session.user.id) : null;
    const item = n && notificacoes.apresentar(n, req.session.user);
    res.redirect(item ? item.link : '/notificacoes');
}

async function marcarTodas(req, res) {
    await modelo.marcarTodas(req.session.user.id);
    res.redirect('/notificacoes');
}

module.exports = { listar, abrir, marcarTodas };
