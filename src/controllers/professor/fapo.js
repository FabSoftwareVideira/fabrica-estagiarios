// FAPO: avaliação feita pelo orientador.
const { setFlash } = require('../../middleware/auth');
const { avisar } = require('../../services/notificacoes');
const faposModel = require('../../models/fapos');
const fichasRascunhosModel = require('../../models/fichasRascunhos');
const { gerarFapoPdf } = require('../../services/fapoPdf');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { enviarPdf } = require('../../utils/respostas');
const { dataLocalIso, dataIsoValida, dataParaInput } = require('../../utils/datas');

async function formulario(req, res) {
    const fapoSalva = await faposModel.buscarPorAluno(req.params.id);
    const rascunhoSalvo = await fichasRascunhosModel.buscar(req.params.id, 'FAPO');

    res.render('professor_fapo', {
        aluno: req.aluno,
        fapoSalva,
        rascunhoSalvo,
        nota: rascunhoSalvo?.dados.nota ?? (fapoSalva ? Number(fapoSalva.nota) : ''),
        comentarios: rascunhoSalvo?.dados.comentarios ?? fapoSalva?.comentarios ?? '',
        dataAssinatura: rascunhoSalvo?.dados.data_assinatura ?? (fapoSalva ? dataParaInput(fapoSalva.data_assinatura) : dataLocalIso()),
        hoje: dataLocalIso(),
    });
}

async function salvar(req, res) {
    if (!conferirFormulario(req, res, `/professor/aluno/${req.params.id}/fapo`)) return;
    const contexto = { versao: req.aluno.versao_estagio, papel: 'orientador_id', usuarioId: req.session.user.id };
    const acao = ['salvar', 'rascunho'].includes(req.body.acao) ? req.body.acao : 'salvar_pdf';
    if (acao === 'rascunho') {
        const campo = (valor, limite = 1500) => typeof valor === 'string' ? valor.slice(0, limite) : '';
        try {
            await fichasRascunhosModel.salvar(req.params.id, 'FAPO', {
                nota: campo(req.body.nota, 10),
                comentarios: campo(req.body.comentarios),
                data_assinatura: campo(req.body.data_assinatura, 10),
            }, contexto);
            setFlash(req, 'success', 'Rascunho da FAPO salvo. Você poderá continuar o preenchimento mais tarde.');
        } catch (err) {
            console.error('[professor/fapo] erro ao salvar rascunho:', err.message);
            setFlash(req, 'error', 'Não foi possível salvar o rascunho da FAPO. Tente novamente.');
        }
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
    const notaBruta = req.body.nota;
    const nota = Number(notaBruta);
    const comentarios = (req.body.comentarios || '').trim();
    const dataAssinatura = req.body.data_assinatura || '';

    const dadosInvalidos = String(notaBruta ?? '').trim() === ''
        || !Number.isFinite(nota)
        || nota < 0
        || nota > 10
        || !dataIsoValida(dataAssinatura);

    if (dadosInvalidos) {
        setFlash(req, 'error', 'Preencha todos os campos obrigatórios com nota entre 0 e 10.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    try {
        const primeira = !await faposModel.buscarPorAluno(req.params.id);
        await faposModel.salvar({
            alunoId: req.params.id,
            nota,
            comentarios,
            dataAssinatura,
            contexto,
        });
        if (primeira) await avisar('fapo_preenchida', req.params.id, req.params.id);
    } catch (err) {
        console.error('[professor/fapo] erro ao salvar ficha:', err.message);
        setFlash(req, 'error', 'Não foi possível salvar a FAPO. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    if (acao === 'salvar') {
        setFlash(req, 'success', 'FAPO salva. O estagiário poderá gerar o PDF na área de fichas.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }

    try {
        const pdfBytes = await gerarFapoPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || '',
            nota,
            comentarios,
            dataAssinatura,
        });

        return enviarPdf(res, 'FAPO', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[professor/fapo] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'A FAPO foi salva, mas não foi possível gerar o PDF. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
}

async function pdf(req, res) {
    const fapo = await faposModel.buscarPorAluno(req.params.id);

    if (!fapo) {
        setFlash(req, 'error', 'Salve a FAPO antes de gerar o PDF.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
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
        console.error('[professor/fapo/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAPO. Tente novamente.');
        return res.redirect(`/professor/aluno/${req.params.id}/fapo`);
    }
}

module.exports = { formulario, salvar, pdf };
