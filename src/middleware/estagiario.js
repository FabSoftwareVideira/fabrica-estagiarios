// Guardas das rotas /professor/aluno/:id: carregam o estudante e conferem o vínculo.
const { setFlash } = require('./auth');
const alunosModel = require('../models/alunos');
const { podeVerAluno, podeArquivar } = require('../utils/acessoAluno');
const { idNaUrlValido } = require('../utils/identificadores');

// ── Painel de fichas ──────────────────────────────────────────────────────
function requirePapelFicha(req, res, next) {
    const papeis = req.session.user.papeis || {};
    if (req.session.user.cargo === 'supervisor' || papeis.orientador || papeis.supervisor) return next();
    setFlash(req, 'error', 'A tela de fichas é exclusiva de orientadores e supervisores.');
    return res.redirect('/professor/inicio');
}

// ── Guardas ──────────────────────────────────────────────────────────────
async function carregarAluno(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    req.aluno = aluno;
    next();
}

// fichas para consulta: só quem tem vínculo com o estudante ou papel de gestão
async function requireVerAluno(req, res, next) {
    if (await podeVerAluno(req.session.user, req.aluno)) return next();
    setFlash(req, 'error', 'Você não tem acesso às fichas deste estudante.');
    return res.redirect('/professor/inicio');
}

// a ata é feita pelo orientador do aluno, depois das horas cumpridas
function requireOrientadorAta(req, res, next) {
    const { aluno } = req;
    if (aluno.status !== 'concluido') {
        setFlash(req, 'error', 'A ata só pode ser preenchida depois que o estagiário cumprir todas as horas.');
        return res.redirect('/professor/aluno/' + aluno.usuario_id);
    }
    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o professor orientador do estagiário pode preencher a ata da banca.');
        return res.redirect('/professor/aluno/' + aluno.usuario_id);
    }
    next();
}

async function requireOrientadorFapo(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }

    if (aluno.status !== 'concluido') {
        setFlash(req, 'error', 'A FAPO só pode ser gerada após a conclusão do estágio.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o professor orientador do estagiário pode gerar a FAPO.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    // com o estágio encerrado a FAPO vira só consulta (o PDF continua liberado)
    if (aluno.encerrado_em && !req.path.endsWith('/pdf')) {
        setFlash(req, 'error', 'O estágio foi encerrado, então a FAPO não pode mais ser alterada. Baixe o PDF ou reabra a ata.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    req.aluno = aluno;
    next();
}

// Só arquiva ou desarquiva quem tem vínculo com o estudante ou papel de gestão.
async function requirePodeArquivar(req, res, next) {
    const aluno = idNaUrlValido(req.params.id) ? await alunosModel.buscarPorUsuarioId(req.params.id) : null;
    if (!aluno || !podeArquivar(req.session.user, aluno)) {
        setFlash(req, 'error', 'Você não pode arquivar ou desarquivar este estagiário.');
        return res.redirect('/professor/dashboard');
    }
    next();
}

module.exports = {
    requirePapelFicha,
    carregarAluno,
    requireVerAluno,
    requireOrientadorAta,
    requireOrientadorFapo,
    requirePodeArquivar,
};
