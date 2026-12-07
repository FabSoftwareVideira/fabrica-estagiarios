// Primeiro acesso de uma conta interna: confirmar o nome.
const { setFlash } = require('../../middleware/auth');
const usuariosModel = require('../../models/usuarios');
const avatares = require('../../config/avatares');

// completar-cadastro fica ANTES do requireNomeConfirmado de propósito:
// é justamente a rota que resolve a pendência (nome incompleto vindo do GitHub).
async function formulario(req, res) {
    const usuario = await usuariosModel.buscarPorId(req.session.user.id);
    if (usuario && usuario.nome_confirmado) return res.redirect('/professor/dashboard');
    res.render('professor_completar_cadastro', {
        nomeAtual: usuario ? usuario.nome : '',
        avatares,
        selectedAvatar: usuario ? (usuario.avatar_emoji || '') : '',
    });
}

async function concluir(req, res) {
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
}

module.exports = { formulario, concluir };
