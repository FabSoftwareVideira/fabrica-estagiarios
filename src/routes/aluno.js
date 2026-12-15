// Área do estudante (/aluno). Cada rota só usa o id da própria sessão.
const router = require('express').Router();
const { requireRole, requireEmAndamento, requireAlunoCompleto, requireEstagioAprovado } = require('../middleware/auth');
const { requireEstagioConcluido, requireListaDeEspera, requireRelatorio, carregarAtividadeDoEstudante } = require('../middleware/estudante');
const estagio = require('../controllers/aluno/estagio');
const concedenteFicha = require('../controllers/concedenteFicha');
const painel = require('../controllers/aluno/painel');
const desligamentos = require('../controllers/aluno/desligamentos');
const faa = require('../controllers/aluno/faa');
const fichas = require('../controllers/aluno/fichas');
const relatorio = require('../controllers/aluno/relatorio');
const atividades = require('../controllers/aluno/atividades');

router.use(requireRole('aluno'));
router.use(requireAlunoCompleto);

// enquanto o primeiro estágio não é aprovado, só estas rotas respondem
router.get('/aguardando', estagio.aguardando);
router.get('/estagio', requireListaDeEspera, estagio.formulario);
router.post('/estagio', requireListaDeEspera, estagio.enviar);
router.post('/estagio/concedente-por-documento', requireListaDeEspera, concedenteFicha.buscarPorDocumento);
router.use(requireEstagioAprovado);

router.get('/dashboard', painel.dashboard);
router.post('/estagio/cancelar', desligamentos.cancelarProprioEstagio);

router.post('/desligamentos/:id/aproveitar', desligamentos.aproveitar);
router.get('/desligamentos/:id/ficha-acompanhamento', desligamentos.fichaAcompanhamento);

router.get('/faa', requireEstagioConcluido, faa.formulario);
router.post('/faa', requireEstagioConcluido, faa.salvar);
router.get('/faa/pdf', requireEstagioConcluido, faa.pdf);
router.get('/fac/pdf', fichas.facPdf);
router.get('/fapo/pdf', requireEstagioConcluido, fichas.fapoPdf);
router.get('/fare/pdf', requireEstagioConcluido, fichas.farePdf);
router.get('/ficha-acompanhamento', fichas.fichaAcompanhamento);

router.get('/relatorio', requireRelatorio, relatorio.formulario);
router.post('/relatorio', requireRelatorio, relatorio.salvar);
router.post('/relatorio/arquivo', requireRelatorio, relatorio.receberPdf, relatorio.salvarArquivo);
router.post('/relatorio/enviar', requireRelatorio, relatorio.enviar);
router.get('/relatorio/pdf', requireRelatorio, relatorio.pdf);

// só enquanto o estágio puder receber alterações
router.get('/atividades', (req, res) => res.redirect('/aluno/dashboard?aba=atividades'));
router.get('/nova-atividade', requireEmAndamento, atividades.nova);
router.post('/nova-atividade', requireEmAndamento, atividades.criar);
router.get('/atividade/:id/editar', requireEmAndamento, carregarAtividadeDoEstudante, atividades.editar);
router.post('/atividade/:id/editar', requireEmAndamento, carregarAtividadeDoEstudante, atividades.atualizar);
router.post('/atividade/:id/excluir', requireEmAndamento, carregarAtividadeDoEstudante, atividades.excluir);

module.exports = router;
