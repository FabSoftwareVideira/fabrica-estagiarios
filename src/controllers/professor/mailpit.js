// Administração > E-mails de teste (só na homologação): repassa a tela do Mailpit,
// que não tem endereço público. Entram o administrador e o setor
// de estágios, com o login do próprio sistema.
const http = require('node:http');
const { emHomologacao } = require('../../config/ambiente');

const destino = { host: 'mailpit-homologacao', port: 8025 };

// Do navegador só segue o necessário: nada de cookies da sessão.
const CABECALHOS = ['accept', 'accept-language', 'content-type', 'content-length', 'if-none-match', 'range'];

function repassar(req, res) {
    if (!emHomologacao()) return res.status(404).render('404');
    // sem a barra, os endereços relativos da tela não funcionam
    if (req.originalUrl === req.baseUrl) return res.redirect(`${req.baseUrl}/`);

    const headers = Object.fromEntries(CABECALHOS.filter((nome) => req.headers[nome]).map((nome) => [nome, req.headers[nome]]));
    const pedido = http.request({
        ...destino, method: req.method, path: req.originalUrl, headers, timeout: 15000,
        // mesma senha do compose; protege se alguém criar um domínio para o Mailpit
        auth: `sistema:${process.env.SESSION_SECRET || ''}`,
    }, (resposta) => {
        // a tela mostra a mensagem numa moldura e traz a própria política de conteúdo
        res.removeHeader('X-Frame-Options');
        res.removeHeader('Content-Security-Policy');
        res.writeHead(resposta.statusCode, resposta.headers);
        resposta.pipe(res);
    });
    pedido.on('timeout', () => pedido.destroy(new Error('tempo esgotado')));
    pedido.on('error', (erro) => {
        console.error('[mailpit] não foi possível abrir:', erro.message);
        if (res.headersSent) return res.destroy();
        res.status(502).send('O Mailpit não respondeu. Confira no Dokploy se o serviço mailpit-homologacao está no ar.');
    });
    res.on('close', () => pedido.destroy());
    req.pipe(pedido);
}

module.exports = { repassar, destino };
