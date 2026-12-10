const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const notificacoes = require('../controllers/conta/notificacoes');
const usuarios = require('../models/usuarios');
const { TOUR_VERSAO } = require('../utils/tour');

router.get('/', (req, res) => {
    if (req.session.user) {
        return res.redirect(req.session.user.tipo === 'professor' ? '/professor/dashboard' : '/aluno/dashboard');
    }
    const { APP_URL } = process.env;
    res.render('login', { enderecoPublico: URL.canParse(APP_URL) ? new URL(APP_URL).origin : null });
});

// Aviso de privacidade e cookies (LGPD): público, inclusive para quem ainda não entrou
router.get('/privacidade', (req, res) => res.render('privacidade'));
// Como funciona: fluxograma do estágio por pessoa, público para apresentar o sistema
router.get('/como-funciona', (req, res) => {
    const { PAPEIS, FASES, PASSOS, DESVIOS } = require('../config/comoFunciona');
    res.render('como_funciona', { papeis: PAPEIS, fases: FASES, passos: PASSOS, desvios: DESVIOS });
});

router.get('/notificacoes', requireAuth, notificacoes.listar);
router.post('/notificacoes/lidas', requireAuth, notificacoes.marcarTodas);
router.get('/notificacoes/:id', requireAuth, notificacoes.abrir);

// Tour guiado: o script avisa quando a pessoa termina ou fecha, e ele não abre mais sozinho
router.post('/conta/tour', requireAuth, async (req, res) => {
    await usuarios.marcarTourVisto(req.session.user.id, TOUR_VERSAO);
    req.session.user.tourVersao = TOUR_VERSAO;
    res.status(204).end();
});

module.exports = router;
