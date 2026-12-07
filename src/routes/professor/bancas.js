const router = require('express').Router();
const bancas = require('../../controllers/professor/bancas');

router.get('/bancas', bancas.listar);
router.get('/bancas/nova', bancas.nova);
router.get('/bancas/exportar.csv', bancas.exportar);
router.get('/aluno/:id/banca', bancas.carregar, bancas.formulario);
router.post('/aluno/:id/banca', bancas.carregar, bancas.salvar);
router.post('/aluno/:id/banca/situacao', bancas.carregar, bancas.definirSituacao);

module.exports = router;
