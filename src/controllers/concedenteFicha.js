const concedentes = require('../models/concedentes');
const { documentoConcedente } = require('../utils/fichaCadastro');

async function buscarPorDocumento(req, res) {
    res.set('Cache-Control', 'no-store');
    const informado = typeof req.body?.documento === 'string' && req.body.documento.length <= 24 ? req.body.documento.trim() : '';
    const documento = documentoConcedente(informado);
    if (!documento) return res.status(204).end();

    const agora = Date.now();
    let consultas = req.session.consultasConcedente;
    if (!consultas || consultas.expira <= agora) consultas = { expira: agora + 60000, total: 0 };
    if (consultas.total >= 20) {
        res.set('Retry-After', String(Math.ceil((consultas.expira - agora) / 1000)));
        return res.status(429).end();
    }
    consultas.total++;
    req.session.consultasConcedente = consultas;

    const cadastro = await concedentes.buscarPorDocumento(documento);
    if (!cadastro?.ativo) return res.status(204).end();
    return res.json({ id: cadastro.id, nome: cadastro.nome, convenio: cadastro.numero_convenio || '' });
}

module.exports = { buscarPorDocumento };
