const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const supervisor = require('../controllers/conta/supervisor');

router.get('/pendente', requireAuth, supervisor.pendente);

module.exports = router;
