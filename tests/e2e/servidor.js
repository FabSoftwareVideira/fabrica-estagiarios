// Servidor dos testes no navegador (Playwright): o mesmo ambiente dos testes de
// integração (PGlite em memória, login pelo cabeçalho x-usuario), com os arquivos
// estáticos, a Driver.js, a CSP e a verificação de origem de verdade.
//
// Porta 4100: o sistema. Porta 4101: controle dos testes (refazer os dados e
// consultar o banco), só em 127.0.0.1.
process.env.APP_ENV = 'test';
process.env.MCP_HABILITADO = 'true';
process.env.MCP_EQUIPE_HABILITADO = 'true';
process.env.MCP_ATIVIDADES_HABILITADO = 'true';
process.env.APP_URL = 'http://127.0.0.1:4100';

const express = require('express');
const { criarAmbiente } = require('../helpers/ambiente');
const { TOUR_VERSAO } = require('../../src/utils/tour');

async function iniciar() {
    const amb = await criarAmbiente({ navegador: true, porta: 4100 });

    // tour: os testes dizem se ele deve abrir; por padrão, todos já viram
    async function semear({ tour = false } = {}) {
        await amb.semear();
        if (!tour) await amb.sql('UPDATE usuarios SET tour_versao = $1', [TOUR_VERSAO]);
    }
    await semear();

    const controle = express();
    controle.use(express.json());
    controle.post('/semear', async (req, res) => { await semear(req.body || {}); res.json({ ok: true }); });
    controle.post('/sql', async (req, res) => {
        try {
            res.json(await amb.sql(req.body.texto, req.body.params || []));
        } catch (erro) {
            res.status(400).json({ erro: erro.message });
        }
    });
    controle.listen(4101, '127.0.0.1', () => console.log('[e2e] sistema em http://127.0.0.1:4100'));
}

iniciar().catch((erro) => {
    console.error(erro);
    process.exit(1);
});
