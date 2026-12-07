// Respostas de arquivo (PDF e CSV). Têm dados pessoais: nunca ficam em cache.
const { nomeParaArquivo } = require('./datas');
const { celulaCsv } = require('./bancas');

const SEM_CACHE = 'no-store, private';

function enviarPdf(res, prefixo, nome, bytes, { modo = 'attachment' } = {}) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${modo}; filename="${prefixo}-${nomeParaArquivo(nome)}.pdf"`);
    res.setHeader('Cache-Control', SEM_CACHE);
    return res.send(Buffer.from(bytes));
}

// linhas: lista de listas de células. O BOM faz o Excel ler os acentos.
function enviarCsv(res, nomeArquivo, linhas) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
    res.setHeader('Cache-Control', SEM_CACHE);
    return res.send('\uFEFF' + linhas.map((linha) => linha.map(celulaCsv).join(';')).join('\r\n'));
}

module.exports = { enviarPdf, enviarCsv };
