// Contas do sistema: administrador e setor de estágios. Contas de administrador
// só são alteradas por outro administrador (protegerContaDeAdministrador).
const router = require('express').Router();
const { requireAdmin } = require('../../middleware/auth');
const { requireVisaoGeral, exigirSetor, protegerContaDeAdministrador, carregarUsuarioEditado } = require('../../middleware/professor');
const usuarios = require('../../controllers/professor/usuarios');
const contas = require('../../controllers/professor/contas');

router.get('/usuarios', exigirSetor('Apenas administradores e servidores do setor de estágios gerenciam usuários.'), usuarios.listar);
router.get('/usuarios/novo', requireVisaoGeral, usuarios.novo);
router.post('/usuarios', requireVisaoGeral, usuarios.criar);
router.get('/usuarios/:id/editar', requireVisaoGeral, protegerContaDeAdministrador, carregarUsuarioEditado, usuarios.editar);
router.post('/usuarios/:id', requireVisaoGeral, protegerContaDeAdministrador, carregarUsuarioEditado, usuarios.atualizar);

router.post('/usuarios/:id/aprovar', requireVisaoGeral, contas.aprovarSupervisorExterno);
router.post('/supervisores/:id/aprovar', requireVisaoGeral, contas.aprovarSupervisorExterno);
router.post('/usuarios/:id/ativo', requireVisaoGeral, protegerContaDeAdministrador, contas.definirAtivo);
router.post('/usuarios/:id/excluir', requireVisaoGeral, protegerContaDeAdministrador, contas.excluir);
router.post('/usuarios/:id/papeis', requireVisaoGeral, protegerContaDeAdministrador, contas.definirPapeis);

// endereços antigos
router.get(['/professores', '/cadastros'], requireAdmin, (req, res) => res.redirect('/professor/usuarios'));

module.exports = router;
