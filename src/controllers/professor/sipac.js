// Instruções da ata no SIPAC (setor de estágios e administração): o que o
// orientador vê no passo a passo para publicar a ata da banca.
const { setFlash } = require('../../middleware/auth');
const configuracaoSipac = require('../../models/configuracaoSipac');

const LIMITES = { tipo_documento: 120, unidade_destino: 160, orientacoes: 2000 };

async function formulario(req, res) {
    res.render('professor_sipac', { config: await configuracaoSipac.buscar(), limites: LIMITES });
}

async function salvar(req, res) {
    const texto = (campo) => String(req.body[campo] || '').trim();
    const valores = Object.fromEntries(Object.keys(LIMITES).map((c) => [c, texto(c)]));
    const longo = Object.keys(LIMITES).find((c) => valores[c].length > LIMITES[c]);
    if (longo) {
        setFlash(req, 'error', 'Um dos campos passou do tamanho permitido. Revise e salve de novo.');
        return res.redirect('/professor/administracao/sipac');
    }
    await configuracaoSipac.salvar({
        tipoDocumento: valores.tipo_documento, unidadeDestino: valores.unidade_destino, orientacoes: valores.orientacoes,
    }, req.session.user.id);
    setFlash(req, 'success', 'Instruções da ata no SIPAC salvas. Os orientadores já veem o texto novo.');
    res.redirect('/professor/administracao/sipac');
}

module.exports = { formulario, salvar };
