// Painel de fichas e fichas do estudante para impressão.
const { setFlash } = require('../../middleware/auth');
const atividadesModel = require('../../models/atividades');
const faasModel = require('../../models/faas');
const pendenciasModel = require('../../models/pendenciasProfessor');
const { gerarFaaPdf } = require('../../services/faaPdf');
const { gerarFichaAcompanhamentoPdf } = require('../../services/fichaAcompanhamentoPdf');
const { DOCUMENTOS, montarFichas } = require('../../utils/fichasProfessor');
const { dataParaInput } = require('../../utils/datas');
const { enviarPdf } = require('../../utils/respostas');

// Tela Fichas: uma tabela por recorte (horas cumpridas, encerrados e
// supervisionados), com uma célula por documento.
const ABAS = ['cumpridas', 'encerrados', 'supervisionados'];

async function painel(req, res) {
    const user = req.session.user;
    const fichas = montarFichas({
        estudantes: await pendenciasModel.listarSituacoes(user.id),
        professorId: user.id,
        ano: req.query.ano,
    });
    const papeis = user.papeis || {};
    // quem só supervisiona não tem orientandos; o recorte de supervisionados
    // aparece para quem supervisiona alguém
    const mostraOrientandos = Boolean(papeis.orientador) || fichas.cumpridas.length > 0 || fichas.totalEncerrados > 0;
    const mostraSupervisionados = fichas.supervisionados.length > 0 || (!mostraOrientandos && Boolean(papeis.supervisor));
    const disponiveis = ABAS.filter((a) => (a === 'supervisionados' ? mostraSupervisionados : mostraOrientandos));
    let aba = ABAS.includes(req.query.aba) && disponiveis.includes(req.query.aba) ? req.query.aba : null;
    // sem escolha, abre no primeiro recorte que tem alguém
    const contagem = { cumpridas: fichas.cumpridas.length, encerrados: fichas.totalEncerrados, supervisionados: fichas.supervisionados.length };
    if (!aba) aba = disponiveis.find((a) => contagem[a] > 0) || disponiveis[0];

    res.render('professor_fichas', { fichas, aba, abas: disponiveis, DOCUMENTOS });
}

// ── Fichas do aluno para impressão (quem pode ver o estudante) ────────
async function fichaAcompanhamento(req, res) {
    const atividades = await atividadesModel.listarPorAluno(req.aluno.usuario_id);
    try {
        const bytes = await gerarFichaAcompanhamentoPdf({ aluno: req.aluno, atividades });
        return enviarPdf(res, 'Ficha-Acompanhamento', req.aluno.nome, bytes);
    } catch (err) {
        console.error('[professor/ficha-acompanhamento] erro:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar a ficha de acompanhamento.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
}

async function faaPdf(req, res) {
    const faa = await faasModel.buscarPorAluno(req.aluno.usuario_id);
    if (!faa) {
        setFlash(req, 'error', 'O estagiário ainda não preencheu a FAA.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
    try {
        const bytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || faa.empresa,
            periodo: faa.periodo,
            notas: faa.notas,
            atividades: faa.atividades,
            respostas: faa.respostas,
            comentarios: faa.comentarios,
            dataAssinatura: dataParaInput(faa.data_assinatura),
        });
        return enviarPdf(res, 'FAA', req.aluno.nome, bytes);
    } catch (err) {
        console.error('[professor/faa/pdf] erro:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAA.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
}

module.exports = { painel, fichaAcompanhamento, faaPdf };
