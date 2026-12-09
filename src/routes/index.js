const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const notificacoes = require('../controllers/conta/notificacoes');

router.get('/', (req, res) => {
    if (req.session.user) {
        return res.redirect(req.session.user.tipo === 'professor' ? '/professor/dashboard' : '/aluno/dashboard');
    }
    const { APP_URL } = process.env;
    res.render('login', { enderecoPublico: URL.canParse(APP_URL) ? new URL(APP_URL).origin : null });
});

// Aviso de privacidade e cookies (LGPD): público, inclusive para quem ainda não entrou
router.get('/privacidade', (req, res) => res.render('privacidade'));

router.get('/notificacoes', requireAuth, notificacoes.listar);
router.post('/notificacoes/lidas', requireAuth, notificacoes.marcarTodas);
router.get('/notificacoes/:id', requireAuth, notificacoes.abrir);

module.exports = router;
