// Fichas que o estudante só imprime.
const { setFlash } = require('../../middleware/auth');
const alunosModel = require('../../models/alunos');
const atividadesModel = require('../../models/atividades');
const usuariosModel = require('../../models/usuarios');
const faposModel = require('../../models/fapos');
const facsModel = require('../../models/facs');
const { gerarFacPdf } = require('../../services/facPdf');
const { gerarFichaAcompanhamentoPdf } = require('../../services/fichaAcompanhamentoPdf');
const { gerarFapoPdf } = require('../../services/fapoPdf');
const { gerarFarePdf } = require('../../services/farePdf');
const { montarContexto, dadosParaPdf } = require('../../services/ataDados');
const { dataParaInput } = require('../../utils/datas');
const { enviarPdf } = require('../../utils/respostas');

async function facPdf(req, res) {
    const fac = await facsModel.buscarPorAluno(req.session.user.id);
    if (!fac) {
        setFlash(req, 'error', 'O supervisor ainda não preencheu a avaliação.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
    const bytes = await gerarFacPdf({ aluno: req.aluno, fac });
    return enviarPdf(res, 'FAC', req.aluno.nome, bytes);
}

async function fapoPdf(req, res) {
    const fapo = await faposModel.buscarPorAluno(req.session.user.id);

    if (!fapo) {
        setFlash(req, 'error', 'A FAPO ainda não foi avaliada pelo seu orientador.');
        return res.redirect('/aluno/dashboard');
    }

    try {
        const pdfBytes = await gerarFapoPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || '',
            nota: Number(fapo.nota),
            comentarios: fapo.comentarios,
            dataAssinatura: dataParaInput(fapo.data_assinatura),
        });

        return enviarPdf(res, 'FAPO', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/fapo/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAPO. Tente novamente.');
        return res.redirect('/aluno/dashboard');
    }
}

async function farePdf(req, res) {
    if (!req.aluno.encerrado_em) {
        setFlash(req, 'error', 'A ata da banca fica disponível depois que o orientador conclui o estágio.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }

    try {
        const contexto = await montarContexto(req.aluno);
        if (!contexto.fare) throw new Error('ata não encontrada');
        const pdfBytes = await gerarFarePdf(dadosParaPdf({ aluno: req.aluno, ...contexto }));

        return enviarPdf(res, 'Ata-Banca', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/fare/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da ata. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
}

async function fichaAcompanhamento(req, res) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (aluno.supervisor_id) {
        const supervisor = await usuariosModel.buscarPorId(aluno.supervisor_id);
        aluno.supervisor_nome = supervisor ? supervisor.nome : (aluno.supervisor_nome || '');
    }
    const atividadesRegistradas = await atividadesModel.listarPorAluno(req.session.user.id);
    const atividades = atividadesRegistradas.filter((atividade) =>
        atividade.status_validacao === 'validada'
    );

    try {
        const pdfBytes = await gerarFichaAcompanhamentoPdf({
            aluno,
            atividades,
        });

        return enviarPdf(res, 'Ficha-Acompanhamento', aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/ficha-acompanhamento] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da ficha de acompanhamento. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
}

module.exports = { facPdf, fapoPdf, farePdf, fichaAcompanhamento };
