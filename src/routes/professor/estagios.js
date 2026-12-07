// Inclusão de estágios e cadastro de concedentes: só o setor de estágios. O
// orientador escolhido pelo estudante também aprova a solicitação dele.
const router = require('express').Router();
const { lerFormularioGrande } = require('../../middleware/seguranca');
const { exigirSetor } = require('../../middleware/professor');
const estagios = require('../../controllers/professor/estagios');
const concedentes = require('../../controllers/professor/concedentes');

router.get('/estagios/novo', estagios.permitirOrientadorEscolhido, estagios.formulario);
router.post('/estagios', estagios.permitirOrientadorEscolhido, estagios.concluir);
router.use('/estagios', exigirSetor('A inclusão de estágios é feita pelo setor de estágios.'));
router.get('/estagios', estagios.listar);
router.post('/estagios/rascunho', estagios.salvarRascunho);
router.post('/estagios/rascunhos/:id/excluir', estagios.excluirRascunho);

router.use('/concedentes', exigirSetor('O cadastro de concedentes é feito pelo setor de estágios.'));
router.get('/concedentes', concedentes.listar);
router.post('/concedentes', concedentes.criar);
// antes de /concedentes/:id, que capturaria "importar"
router.get('/concedentes/modelo.csv', concedentes.modeloCsv);
router.post('/concedentes/importar', lerFormularioGrande, concedentes.previaImportacao);
router.post('/concedentes/importar/confirmar', lerFormularioGrande, concedentes.confirmarImportacao);
router.post('/concedentes/:id', concedentes.atualizar);
router.post('/concedentes/:id/ativo', concedentes.definirAtivo);

module.exports = router;
