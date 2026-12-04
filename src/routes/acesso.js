const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');

// Não há mais escolha de perfil no primeiro acesso: quem entra com um e-mail
// fora do campus é estudante, e os supervisores externos são cadastrados pelo
// setor de estágios. Links antigos para /acesso/perfil seguem para a tela inicial.
const irParaInicio = (req, res) => res.redirect('/login');
router.get('/perfil', requireAuth, irParaInicio);
router.post('/perfil', requireAuth, irParaInicio);

module.exports = router;
