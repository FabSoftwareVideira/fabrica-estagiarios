// Gestão: acompanhamento, indicadores, e-mails e e-mails de teste da homologação
// (setor de estágios e administrador) e backups (só administrador).
const router = require('express').Router();
const { requireAdmin } = require('../../middleware/auth');
const { requireVisaoGeral } = require('../../middleware/professor');
const painel = require('../../controllers/professor/painel');
const acompanhamento = require('../../controllers/professor/acompanhamento');
const indicadores = require('../../controllers/professor/indicadores');
const emails = require('../../controllers/professor/emails');
const sipac = require('../../controllers/professor/sipac');
const relatorioSemanal = require('../../controllers/professor/relatorioSemanal');
const backups = require('../../controllers/professor/backups');
const mailpit = require('../../controllers/professor/mailpit');
const consultasIa = require('../../controllers/professor/consultasIa');

router.get('/administracao', requireVisaoGeral, painel.administracao);
router.get('/acompanhamento', requireVisaoGeral, acompanhamento.listar);
router.get('/indicadores', requireVisaoGeral, indicadores.mostrar);
router.get('/indicadores/exportar.csv', requireVisaoGeral, indicadores.exportar);

router.get('/emails', requireVisaoGeral, emails.formulario);
router.post('/emails', requireVisaoGeral, emails.salvar);
router.post('/emails/teste', requireVisaoGeral, emails.testar);
router.get('/administracao/sipac', requireVisaoGeral, sipac.formulario);
router.post('/administracao/sipac', requireVisaoGeral, sipac.salvar);
router.get('/relatorio-semanal', requireVisaoGeral, relatorioSemanal.formulario);
router.post('/relatorio-semanal', requireVisaoGeral, relatorioSemanal.salvar);
router.post('/relatorio-semanal/enviar-agora', requireVisaoGeral, relatorioSemanal.enviarAgora);

router.get('/administracao/backups', requireAdmin, backups.listar);
router.post('/administracao/backups', requireAdmin, backups.criar);
router.post('/administracao/backups/importar', requireAdmin, backups.importar);
router.get('/administracao/backups/:nome', requireAdmin, backups.baixar);
router.post('/administracao/backups/:nome/restaurar', requireAdmin, backups.restaurar);
router.post('/administracao/backups/:nome/excluir', requireAdmin, backups.excluir);

router.get('/administracao/consultas-ia', requireAdmin, consultasIa.listar);

router.use('/administracao/mailpit', requireVisaoGeral, mailpit.repassar);

module.exports = router;
