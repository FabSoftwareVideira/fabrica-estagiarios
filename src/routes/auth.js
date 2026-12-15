const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const perfil = require('../controllers/conta/perfil');
const cadastro = require('../controllers/conta/cadastro');
const concedenteFicha = require('../controllers/concedenteFicha');
const google = require('../controllers/conta/google');

router.get('/login', google.login);
router.get('/estagio/iniciar', google.iniciarEstagio);
router.get('/auth/google', google.entrar);
router.get('/auth/google/callback', google.retorno);
router.get('/logout', google.sair);

// primeiro cadastro do estudante: ainda sem conta, só com a identidade do Google
router.get('/cadastro', cadastro.exigirNovoEstudante, cadastro.formulario);
router.post('/cadastro', cadastro.exigirNovoEstudante, cadastro.enviar);
router.post('/cadastro/concedente-por-documento', cadastro.exigirNovoEstudante, concedenteFicha.buscarPorDocumento);

router.get('/perfil', requireAuth, perfil.mostrar);
router.post('/perfil', requireAuth, perfil.atualizar);

module.exports = router;
