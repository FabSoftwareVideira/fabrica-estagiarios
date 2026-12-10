// Fichas do estagiário: FAPO (orientador), FAC (supervisor), FAA, ata e relatório.
const router = require('express').Router();
const { requirePapelFicha, carregarAluno, requireVerAluno, requireOrientadorAta, requireOrientadorFapo } = require('../../middleware/estagiario');
const fichas = require('../../controllers/professor/fichas');
const fapo = require('../../controllers/professor/fapo');
const fac = require('../../controllers/professor/fac');
const ata = require('../../controllers/professor/ata');
const relatorio = require('../../controllers/professor/relatorio');

router.get('/fichas', requirePapelFicha, fichas.painel);
router.get('/aluno/:id/ficha-acompanhamento', carregarAluno, requireVerAluno, fichas.fichaAcompanhamento);
router.get('/aluno/:id/faa/pdf', carregarAluno, requireVerAluno, fichas.faaPdf);

router.get('/aluno/:id/fapo', requireOrientadorFapo, fapo.formulario);
router.post('/aluno/:id/fapo', requireOrientadorFapo, fapo.salvar);
router.get('/aluno/:id/fapo/pdf', requireOrientadorFapo, fapo.pdf);

router.get('/aluno/:id/fac', fac.carregar, fac.formulario);
router.post('/aluno/:id/fac', fac.carregar, fac.salvar);
router.get('/aluno/:id/fac/pdf', fac.carregar, fac.pdf);

router.get('/aluno/:id/fare', carregarAluno, requireOrientadorAta, ata.formulario);
router.post('/aluno/:id/fare', carregarAluno, requireOrientadorAta, ata.salvar);
router.get('/aluno/:id/fare/pdf', carregarAluno, ata.pdf);
router.post('/aluno/:id/fare/reabrir', carregarAluno, ata.reabrir);
router.post('/aluno/:id/ata-publicada', carregarAluno, ata.publicarSipac);
router.post('/aluno/:id/ata-sipac', carregarAluno, ata.registrarSipac);

router.get('/aluno/:id/relatorio', carregarAluno, requireVerAluno, relatorio.mostrar);
router.post('/aluno/:id/relatorio/avaliar', carregarAluno, relatorio.avaliar);
router.get('/aluno/:id/relatorio/pdf', carregarAluno, requireVerAluno, relatorio.pdf);

module.exports = router;
