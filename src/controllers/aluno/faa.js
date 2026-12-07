// FAA: autoavaliação do estudante.
const { setFlash } = require('../../middleware/auth');
const atividadesModel = require('../../models/atividades');
const faasModel = require('../../models/faas');
const fichasRascunhosModel = require('../../models/fichasRascunhos');
const { gerarFaaPdf, formatarDataBr } = require('../../services/faaPdf');
const { dataLocalIso, dataIsoValida, dataParaInput } = require('../../utils/datas');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { enviarPdf } = require('../../utils/respostas');

async function formulario(req, res) {
    const faaSalva = await faasModel.buscarPorAluno(req.session.user.id);
    const rascunhoSalvo = await fichasRascunhosModel.buscar(req.session.user.id, 'FAA');
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    const validadas = atividades
        .filter((a) => a.status_validacao === 'validada')
        .sort((a, b) => new Date(a.data) - new Date(b.data));

    const datas = validadas
        .map((a) => new Date(a.data))
        .filter((data) => !Number.isNaN(data.getTime()));

    const periodoSugerido = datas.length > 0
        ? `${formatarDataBr(datas[0])} a ${formatarDataBr(datas[datas.length - 1])}`
        : '';

    res.render('aluno_faa', {
        aluno: req.aluno,
        faaSalva,
        rascunhoSalvo,
        periodo: rascunhoSalvo?.dados.periodo ?? faaSalva?.periodo ?? periodoSugerido,
        atividadesTexto: rascunhoSalvo?.dados.atividades ?? faaSalva?.atividades ?? '',
        comentarios: rascunhoSalvo?.dados.comentarios ?? faaSalva?.comentarios ?? '',
        dataAssinatura: rascunhoSalvo?.dados.data_assinatura ?? (faaSalva ? dataParaInput(faaSalva.data_assinatura) : dataLocalIso()),
        notasSalvas: rascunhoSalvo?.dados.notas ?? faaSalva?.notas ?? [],
        respostasSalvas: rascunhoSalvo?.dados.respostas ?? faaSalva?.respostas ?? [],
        somenteLeitura: Boolean(req.aluno.encerrado_em),
    });
}

async function salvar(req, res) {
    if (!conferirFormulario(req, res, '/aluno/faa')) return;
    if (req.aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado e a FAA não pode mais ser alterada. Você pode apenas imprimir as fichas.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }

    const acao = ['salvar', 'rascunho'].includes(req.body.acao) ? req.body.acao : 'salvar_pdf';
    // a empresa é a cadastrada no estágio pelo professor, nunca digitada pelo aluno
    const empresa = (req.aluno.empresa || '').trim();

    if (!empresa) {
        setFlash(req, 'error', 'A empresa/concedente não foi cadastrada pelo professor do estágio.');
        return res.redirect('/aluno/faa');
    }

    if (acao === 'rascunho') {
        const campo = (valor, limite = 5000) => typeof valor === 'string' ? valor.slice(0, limite) : '';
        const dados = {
            periodo: campo(req.body.periodo, 80),
            atividades: campo(req.body.atividades),
            comentarios: campo(req.body.comentarios, 1500),
            data_assinatura: campo(req.body.data_assinatura, 10),
            notas: Array.from({ length: 10 }, (_, i) => campo(req.body[`nota_${i + 1}`], 10)),
            respostas: Array.from({ length: 7 }, (_, i) => campo(req.body[`q_${i + 1}`], 20)),
        };
        try {
            await fichasRascunhosModel.salvar(req.session.user.id, 'FAA', dados, { versao: req.aluno.versao_estagio });
            setFlash(req, 'success', 'Rascunho da FAA salvo. Você poderá continuar o preenchimento mais tarde.');
        } catch (err) {
            console.error('[aluno/faa] erro ao salvar rascunho:', err.message);
            setFlash(req, 'error', 'Não foi possível salvar o rascunho da FAA. Tente novamente.');
        }
        return res.redirect('/aluno/faa');
    }

    const periodo = (req.body.periodo || '').trim();
    const atividades = (req.body.atividades || '').trim();
    const comentarios = (req.body.comentarios || '').trim();
    const notasBrutas = Array.from({ length: 10 }, (_, i) => req.body[`nota_${i + 1}`]);
    const notas = notasBrutas.map((nota) => Number(nota));
    const respostas = Array.from({ length: 7 }, (_, i) => req.body[`q_${i + 1}`]);
    const respostasValidas = ['sim', 'nao', 'mais_menos'];

    const dataAssinatura = req.body.data_assinatura || '';

    const dadosInvalidos = !periodo
        || !atividades
        || !dataIsoValida(dataAssinatura)
        || notasBrutas.some((nota) => String(nota ?? '').trim() === '')
        || notas.some((nota) => !Number.isFinite(nota) || nota < 0 || nota > 10)
        || respostas.some((resposta) => !respostasValidas.includes(resposta));

    if (dadosInvalidos) {
        setFlash(req, 'error', 'Preencha todos os campos obrigatórios com notas entre 0 e 10.');
        return res.redirect('/aluno/faa');
    }

    try {
        await faasModel.salvar({
            alunoId: req.session.user.id,
            empresa,
            periodo,
            notas,
            atividades,
            respostas,
            comentarios,
            dataAssinatura,
            contexto: { versao: req.aluno.versao_estagio },
        });
    } catch (err) {
        console.error('[aluno/faa] erro ao salvar ficha:', err.message);
        setFlash(req, 'error', 'Não foi possível salvar a ficha da FAA. Tente novamente.');
        return res.redirect('/aluno/faa');
    }

    if (acao === 'salvar') {
        setFlash(req, 'success', 'Ficha salva. Você pode alterá-la e gerar o PDF quando quiser.');
        return res.redirect('/aluno/faa');
    }

    try {
        const pdfBytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa,
            periodo,
            notas,
            atividades,
            respostas,
            comentarios,
            dataAssinatura,
        });

        return enviarPdf(res, 'FAA', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/faa] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'A ficha foi salva, mas não foi possível gerar o PDF. Tente novamente.');
        return res.redirect('/aluno/faa');
    }
}

async function pdf(req, res) {
    const faa = await faasModel.buscarPorAluno(req.session.user.id);

    if (!faa) {
        setFlash(req, 'error', 'Salve a ficha da FAA antes de gerar o PDF.');
        return res.redirect('/aluno/faa');
    }

    try {
        const pdfBytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || faa.empresa,
            periodo: faa.periodo,
            notas: faa.notas,
            atividades: faa.atividades,
            respostas: faa.respostas,
            comentarios: faa.comentarios,
            dataAssinatura: dataParaInput(faa.data_assinatura),
        });

        return enviarPdf(res, 'FAA', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/faa/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAA. Tente novamente.');
        return res.redirect('/aluno/faa');
    }
}

module.exports = { formulario, salvar, pdf };
