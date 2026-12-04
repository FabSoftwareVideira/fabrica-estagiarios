// Cadastro de empresas e pessoas concedentes, feito pelo setor de estágios
// (servidores e administradores). As concedentes cadastradas aparecem para
// escolha na inclusão, na aprovação e na edição dos estágios.
// Montado dentro de /professor.
const router = require('express').Router();
const { setFlash } = require('../middleware/auth');
const { veTodosOsEstagios } = require('../config/papeis');
const concedentesModel = require('../models/concedentes');
const { lerDocumento, formatarDocumento } = require('../utils/documento');

router.use('/concedentes', (req, res, next) => {
    if (veTodosOsEstagios(req.session.user)) return next();
    setFlash(req, 'error', 'O cadastro de concedentes é feito pelo setor de estágios.');
    return res.redirect('/professor/inicio');
});

const idValido = (valor) => /^[1-9]\d{0,9}$/.test(String(valor || '')) && Number(valor) <= 2147483647;

async function renderizar(res, { valores = {}, editando = null, erros = [], busca = '', status = 200 } = {}) {
    const concedentes = await concedentesModel.listar({ busca });
    res.status(status).render('professor_concedentes', {
        concedentes, valores, editando, erros, busca, formatarDocumento,
    });
}

function lerFormulario(body) {
    const nome = typeof body.nome === 'string' ? body.nome.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
    const documentoInformado = typeof body.documento === 'string' ? body.documento.trim().slice(0, 30) : '';
    const documento = lerDocumento(documentoInformado);
    const erros = [];
    if (nome.length < 2) erros.push('Informe o nome da empresa ou da pessoa concedente.');
    if (!documento.tipo) erros.push('Informe o CPF (11 números) ou o CNPJ (14 números) da concedente.');
    else if (!documento.valido) erros.push(`O ${documento.tipo.toUpperCase()} informado não é válido. Confira os números.`);
    return { valores: { nome, documento: documentoInformado }, dados: { nome, documento: documento.digitos }, erros };
}

const mensagemDuplicado = 'Já existe uma concedente com este CPF/CNPJ. Procure-a na lista abaixo.';

router.get('/concedentes', async (req, res) => {
    const busca = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    let editando = null;
    if (idValido(req.query.editar)) editando = await concedentesModel.buscar(req.query.editar);
    const valores = editando ? { nome: editando.nome, documento: formatarDocumento(editando.documento) } : {};
    return renderizar(res, { valores, editando, busca });
});

router.post('/concedentes', async (req, res) => {
    const { valores, dados, erros } = lerFormulario(req.body);
    if (erros.length) return renderizar(res, { valores, erros, status: 422 });
    try {
        await concedentesModel.criar({ ...dados, usuarioId: req.session.user.id });
    } catch (e) {
        if (e.code !== '23505') throw e;
        return renderizar(res, { valores, erros: [mensagemDuplicado], status: 422 });
    }
    setFlash(req, 'success', `Concedente "${dados.nome}" cadastrada. Ela já aparece na inclusão e na aprovação de estágios.`);
    return res.redirect('/professor/concedentes');
});

router.post('/concedentes/:id', async (req, res) => {
    const concedente = idValido(req.params.id) ? await concedentesModel.buscar(req.params.id) : null;
    if (!concedente) {
        setFlash(req, 'error', 'Concedente não encontrada.');
        return res.redirect('/professor/concedentes');
    }
    const { valores, dados, erros } = lerFormulario(req.body);
    if (erros.length) return renderizar(res, { valores, editando: concedente, erros, status: 422 });
    try {
        await concedentesModel.atualizar(concedente.id, dados);
    } catch (e) {
        if (e.code !== '23505') throw e;
        return renderizar(res, { valores, editando: concedente, erros: [mensagemDuplicado], status: 422 });
    }
    setFlash(req, 'success', 'Concedente atualizada. O novo nome também vale para os estágios em andamento.');
    return res.redirect('/professor/concedentes');
});

// Desativar tira a concedente das opções de novos estágios; os atuais continuam com ela.
router.post('/concedentes/:id/ativo', async (req, res) => {
    const ativo = req.body.ativo === 'true';
    const alterou = idValido(req.params.id) && await concedentesModel.definirAtivo(req.params.id, ativo);
    setFlash(req, alterou ? 'success' : 'error', !alterou ? 'Concedente não encontrada.'
        : (ativo ? 'Concedente reativada.' : 'Concedente desativada. Ela não aparece mais para novos estágios; os estágios atuais continuam com ela.'));
    return res.redirect('/professor/concedentes');
});

module.exports = router;
