// Situação das contas: aprovar supervisor externo, ativar, excluir e trocar papéis.
const { setFlash } = require('../../middleware/auth');
const usuariosModel = require('../../models/usuarios');
const professoresModel = require('../../models/professores');
const { ADMIN_PRINCIPAL_EMAIL } = require('../../config/constants');
const { PAPEIS } = require('../../config/papeis');
const { validarPapeis, papeisComoObjeto, papeisPermitidos } = require('../../services/papeisDaConta');
const { avisarAcessoSupervisor } = require('../../services/acessoSupervisor');
const notificacoesModel = require('../../models/notificacoes');

async function aprovarSupervisorExterno(req, res) {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || id === Number(req.session.user.id)) {
        setFlash(req, 'error', 'Você não pode aprovar a própria solicitação.');
        return res.redirect('/professor/usuarios');
    }
    const aprovado = await professoresModel.aprovarSupervisor(id);
    let enviado = null;
    if (aprovado) {
        await notificacoesModel.resolverSupervisorPendente(id);
        enviado = await avisarAcessoSupervisor(id);
    }
    setFlash(req, aprovado ? 'success' : 'error', aprovado
        ? `Supervisor externo aprovado.${enviado.ok && !enviado.desativado ? ' Ele recebeu um e-mail com o acesso.' : ''}`
        : 'Solicitação não encontrada ou já aprovada.');
    res.redirect('/professor/usuarios');
}

async function definirAtivo(req, res) {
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
}

async function excluir(req, res) {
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
}

// Troca só os papéis de uma conta interna (a edição completa fica em /usuarios/:id).
async function definirPapeis(req, res) {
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
    const marcados = papeisPermitidos(req, alvo);
    const erroPapeis = await validarPapeis(alvo, marcados);
    if (erroPapeis) {
        setFlash(req, 'error', erroPapeis);
        return res.redirect(voltar);
    }
    await professoresModel.definirPapeis(id, papeisComoObjeto(marcados));
    const nomes = PAPEIS.filter((p) => marcados.has(p.chave)).map((p) => p.rotulo).join(', ');
    setFlash(req, 'success', `Papéis de ${alvo.nome} atualizados: ${nomes}.`);
    res.redirect(voltar);
}

module.exports = { aprovarSupervisorExterno, definirAtivo, excluir, definirPapeis };
