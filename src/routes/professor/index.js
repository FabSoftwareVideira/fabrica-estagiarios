// Área /professor. A ordem importa: papel → ids da URL → perfil (e limites do
// supervisor externo) → nome confirmado → telas.
const router = require('express').Router();
const { requireRole, requireNomeConfirmado } = require('../../middleware/auth');
const { validarIdsDaUrl, carregarPerfil } = require('../../middleware/professor');
const cadastro = require('../../controllers/professor/cadastro');

router.use(requireRole('professor'), validarIdsDaUrl, carregarPerfil);

// antes do requireNomeConfirmado de propósito: é a rota que resolve essa pendência
router.get('/completar-cadastro', cadastro.formulario);
router.post('/completar-cadastro', cadastro.concluir);
router.use(requireNomeConfirmado);

router.use(require('./fichas'));
router.use(require('./bancas'));
router.use(require('./estagios'));
router.use(require('./estagiarios'));
router.use(require('./gestao'));
router.use(require('./usuarios'));

module.exports = router;
