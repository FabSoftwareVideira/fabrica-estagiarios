// Painel, tela do estagiário, aprovação, validação de horas, desligamento e arquivo.
// As ações em /aluno/:id conferem o vínculo com o estudante no controller ou no guarda.
const router = require('express').Router();
const { requireVisaoGeral } = require('../../middleware/professor');
const { requirePodeArquivar } = require('../../middleware/estagiario');
const painel = require('../../controllers/professor/painel');
const estagiario = require('../../controllers/professor/estagiario');
const edicaoEstagio = require('../../controllers/professor/edicaoEstagio');
const aprovacao = require('../../controllers/professor/aprovacao');
const atividades = require('../../controllers/professor/atividades');
const desligamentos = require('../../controllers/professor/desligamentos');
const arquivo = require('../../controllers/professor/arquivo');

router.get('/inicio', painel.inicio);
router.get('/dashboard', painel.dashboard);

router.get('/aluno/:id', estagiario.detalhar);
router.post('/aluno/:id', edicaoEstagio.atualizar);
router.post('/aluno/:id/dados', requireVisaoGeral, estagiario.atualizarDados);
router.post('/aluno/:id/curso', estagiario.atualizarCurso);

router.get('/cadastro-aluno/:id', aprovacao.formulario);
router.post('/cadastro-aluno/:id', aprovacao.aprovar);

router.post('/aluno/:id/atividade/:atividadeId/validar', atividades.validar);
router.post('/aluno/:id/atividade/:atividadeId/invalidar', atividades.invalidar);

router.post('/aluno/:id/desligar', desligamentos.desligar);
router.post('/aluno/:id/desligamentos/:desligamentoId/confirmar', desligamentos.confirmar);
router.post('/desligamentos/:id/reverter', desligamentos.reverter);

router.get('/arquivados', arquivo.listar);
router.post('/aluno/:id/arquivar', requirePodeArquivar, arquivo.arquivar);
router.post('/aluno/:id/desarquivar', requirePodeArquivar, arquivo.desarquivar);
router.post('/aluno/:id/aviso-conclusao', requireVisaoGeral, arquivo.avisarConclusao);
router.post('/aluno/:id/excluir', requireVisaoGeral, arquivo.excluir);

module.exports = router;
