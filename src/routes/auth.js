const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const perfil = require('../controllers/conta/perfil');
const google = require('../controllers/conta/google');

router.get('/login', google.login);
router.get('/estagio/iniciar', google.iniciarEstagio);
router.get('/auth/google', google.entrar);
router.get('/auth/google/callback', google.retorno);
router.get('/logout', google.sair);

router.get('/perfil', requireAuth, perfil.mostrar);
router.post('/perfil', requireAuth, perfil.atualizar);

module.exports = router;
