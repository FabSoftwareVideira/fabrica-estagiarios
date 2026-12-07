// Regras dos papéis das contas internas (administrador, servidor, orientador, supervisor).
const { ADMIN_PRINCIPAL_EMAIL } = require('../config/constants');
const professoresModel = require('../models/professores');
const { CHAVES_PAPEIS, papeisDoPerfil } = require('../config/papeis');

// Gestão de usuários: administrador e setor de estágios. O setor de estágios não
// concede nem retira o papel de administrador e não altera contas de administrador
// (mudar o e-mail de uma delas, por exemplo, entregaria o acesso a outra pessoa).
const ehAdministrador = (user) => user.cargo === 'admin';

// O e-mail do administrador principal dá acesso de administrador a quem entra com
// ele: só um administrador pode colocá-lo numa conta. emailAtual: o da conta editada.
const MENSAGEM_EMAIL_RESERVADO = 'Este e-mail é reservado ao administrador principal do sistema.';
const ehEmailPrincipal = (email) => String(email || '').toLowerCase() === ADMIN_PRINCIPAL_EMAIL.toLowerCase();
function emailReservado(user, email, emailAtual = '') {
    return ehEmailPrincipal(email) && !ehEmailPrincipal(emailAtual) && !ehAdministrador(user);
}

// Papéis que serão gravados: o administrador principal nunca perde o de
// administrador, e quem não é administrador não marca nem desmarca esse papel.
function papeisPermitidos(req, alvo) {
    const marcados = limitarPapelAdmin(req, lerPapeisMarcados(req.body), alvo.cargo === 'admin');
    if (ehAdministrador(req.session.user) && ehEmailPrincipal(alvo.email)) marcados.add('admin');
    return marcados;
}

// Quem não é administrador não marca nem desmarca o papel de administrador.
function limitarPapelAdmin(req, marcados, eraAdmin) {
    if (ehAdministrador(req.session.user)) return marcados;
    if (eraAdmin) marcados.add('admin'); else marcados.delete('admin');
    return marcados;
}

const lerPapeisMarcados = (body) => new Set([].concat(body.papeis || []).filter((p) => CHAVES_PAPEIS.includes(p)));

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

module.exports = {
    emailReservado, ehEmailPrincipal, papeisPermitidos, MENSAGEM_EMAIL_RESERVADO,
    ehAdministrador, limitarPapelAdmin, lerPapeisMarcados, validarPapeis, papeisComoObjeto,
};
