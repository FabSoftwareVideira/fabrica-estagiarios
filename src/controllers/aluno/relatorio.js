// Relatório descritivo de estágio.
// Depois de cumprir as horas, o estudante envia o relatório ao orientador:
// o PDF do modelo do curso ou, nos cursos que permitem, escrito no sistema.
const { setFlash } = require('../../middleware/auth');
const { avisar } = require('../../services/notificacoes');
const express = require('express');
const relatoriosModel = require('../../models/relatorios');
const { pdfDoRelatorio } = require('../../services/relatorioPdf');
const { avisarRelatorio } = require('../../services/avisoRelatorio');
const { podeEscrever, SECOES_EMPRESA, SECOES_FINAIS, SITUACOES_RELATORIO, LIMITES, ETAPAS_RELATORIO, CHAVES_ETAPAS } = require('../../config/relatorio');
const { contextoDoEstagio, completarComSugestoes } = require('../../services/relatorioSugestoes');
const { enviarPdf } = require('../../utils/respostas');

const relatorioEditavel = (aluno, relatorio) => !aluno.encerrado_em && !aluno.arquivado
    && (!relatorio || ['rascunho', 'devolvido'].includes(relatorio.situacao));

const textoDoAvisoRelatorio = (aviso) => (aviso.desativado ? '' : aviso.ok
    ? ' O orientador foi avisado por e-mail.'
    : ' Não foi possível avisar o orientador por e-mail; avise-o por outro meio.');

// Etapa a mostrar: a pedida (?etapa=) ou, sem pedido, a primeira com pendência.
function etapaDoRelatorio(req, escrever, pendencias) {
    const { relatorio } = req;
    if (!relatorioEditavel(req.aluno, relatorio)) return 'resumo';
    if (!escrever) return 'pdf';
    const pedida = req.query.etapa || { pdf: 'pdf', escrever: 'estagio' }[req.query.modo];
    if (pedida === 'pdf' || pedida === 'inicio' || CHAVES_ETAPAS.includes(pedida)) return pedida;
    if (!relatorio) return 'inicio';
    if (relatorio.formato === 'pdf') return 'pdf';
    return CHAVES_ETAPAS.find((chave) => pendencias[chave] && pendencias[chave].length) || 'revisao';
}

async function formulario(req, res) {
    const escrever = podeEscrever(req.aluno.curso);
    const salvos = req.relatorio && req.relatorio.formato === 'escrito' ? req.relatorio.dados : null;
    const pendencias = relatoriosModel.pendenciasPorEtapa(salvos || {});
    const etapa = etapaDoRelatorio(req, escrever, pendencias);
    const formulario = req.session.relatorioForm || null;
    delete req.session.relatorioForm;
    const contexto = await contextoDoEstagio(req.aluno);
    // nas etapas do formulário, o que ainda está vazio vem sugerido pelo sistema
    const { dados, sugeridas } = CHAVES_ETAPAS.includes(etapa) && etapa !== 'revisao'
        ? completarComSugestoes(formulario || salvos, contexto)
        : { dados: salvos || { empresa: {}, atividades: [], finais: {} }, sugeridas: [] };
    res.render('aluno_relatorio', {
        aluno: req.aluno, relatorio: req.relatorio, podeEscrever: escrever, etapa,
        editavel: relatorioEditavel(req.aluno, req.relatorio),
        dados, sugeridas, salvos, pendencias, contexto,
        SECOES_EMPRESA, SECOES_FINAIS, SITUACOES_RELATORIO, LIMITES, ETAPAS_RELATORIO,
    });
}

// Relatório escrito no sistema. Com `etapa`, grava só a parte daquela tela e
// segue para a próxima (avancar), a anterior (voltar), a escolhida (ir) ou
// fica (rascunho); `acao=enviar` manda ao orientador. Sem `etapa`, o corpo
// traz o relatório inteiro.
async function salvar(req, res) {
    if (!podeEscrever(req.aluno.curso)) {
        setFlash(req, 'error', 'O relatório do seu curso é enviado em PDF, no modelo do curso.');
        return res.redirect('/aluno/relatorio');
    }
    if (!relatorioEditavel(req.aluno, req.relatorio)) {
        setFlash(req, 'error', 'O relatório já foi enviado ao orientador e não pode ser alterado agora.');
        return res.redirect('/aluno/relatorio');
    }
    const etapa = CHAVES_ETAPAS.includes(req.body.etapa) ? req.body.etapa : null;
    const atuais = req.relatorio && req.relatorio.formato === 'escrito' ? req.relatorio.dados : null;
    const dados = etapa ? relatoriosModel.mesclarEtapa(atuais, etapa, req.body) : relatoriosModel.lerDados(req.body);
    const salvo = await relatoriosModel.salvarEscrito(req.aluno.usuario_id, req.aluno.versao_estagio, dados);
    if (!salvo) {
        setFlash(req, 'error', 'O relatório não pode ser alterado agora.');
        return res.redirect('/aluno/relatorio');
    }
    const acao = req.body.acao;
    if (acao !== 'enviar') {
        const indice = Math.max(0, CHAVES_ETAPAS.indexOf(etapa || 'estagio'));
        let destino = CHAVES_ETAPAS.includes(req.body.ir) ? req.body.ir : CHAVES_ETAPAS[indice];
        if (!CHAVES_ETAPAS.includes(req.body.ir) && acao === 'avancar') destino = CHAVES_ETAPAS[Math.min(indice + 1, CHAVES_ETAPAS.length - 1)];
        if (!CHAVES_ETAPAS.includes(req.body.ir) && acao === 'voltar') destino = CHAVES_ETAPAS[Math.max(indice - 1, 0)];
        if (acao === 'rascunho' || (!etapa && !req.body.ir)) setFlash(req, 'success', 'Rascunho do relatório salvo. Você pode continuar depois.');
        return res.redirect(`/aluno/relatorio?etapa=${destino}`);
    }
    const faltando = relatoriosModel.pendenciasParaEnvio(dados);
    if (faltando.length) {
        setFlash(req, 'error', `O rascunho foi salvo, mas para enviar ao orientador falta preencher: ${faltando.slice(0, 6).join('; ')}${faltando.length > 6 ? '…' : ''}.`);
        return res.redirect('/aluno/relatorio?etapa=revisao');
    }
    await relatoriosModel.enviar(req.aluno.usuario_id, req.aluno.versao_estagio, req.aluno.nome);
    await avisar('relatorio_enviado', req.aluno.usuario_id, req.aluno.orientador_id);
    const aviso = await avisarRelatorio('enviado', req.aluno.usuario_id);
    setFlash(req, 'success', 'Relatório enviado ao orientador para avaliação.' + textoDoAvisoRelatorio(aviso));
    res.redirect('/aluno/relatorio');
}

// Upload do PDF: a página envia o arquivo como application/pdf (sem multipart).
const lerPdf = express.raw({ type: 'application/pdf', limit: LIMITES.arquivoBytes });
function receberPdf(req, res, next) {
    lerPdf(req, res, (erro) => {
        if (erro) {
            return res.status(erro.status === 413 ? 413 : 400).json({ ok: false, mensagem: erro.status === 413
                ? `O arquivo passa de ${LIMITES.arquivoBytes / 1024 / 1024} MB. Diminua o tamanho do PDF e tente de novo.`
                : 'Não foi possível ler o arquivo enviado.' });
        }
        return next();
    });
}

async function salvarArquivo(req, res) {
    if (!relatorioEditavel(req.aluno, req.relatorio)) {
        return res.status(409).json({ ok: false, mensagem: 'O relatório já foi enviado ao orientador e não pode ser alterado agora.' });
    }
    const arquivo = req.body;
    if (!Buffer.isBuffer(arquivo) || arquivo.length < 5 || arquivo.subarray(0, 5).toString('latin1') !== '%PDF-') {
        return res.status(400).json({ ok: false, mensagem: 'Envie o relatório em PDF.' });
    }
    let nome = 'relatorio.pdf';
    try { nome = decodeURIComponent(String(req.get('x-nome-arquivo') || nome)); } catch { /* mantém o padrão */ }
    nome = nome.replace(/[\\/\u0000-\u001f]/g, '').slice(0, 150) || 'relatorio.pdf';
    await relatoriosModel.salvarArquivo(req.aluno.usuario_id, req.aluno.versao_estagio, arquivo, nome);
    setFlash(req, 'success', 'PDF do relatório recebido. Confira o arquivo e envie ao orientador.');
    return res.json({ ok: true });
}

async function enviar(req, res) {
    if (!req.relatorio || req.relatorio.formato !== 'pdf' || !relatorioEditavel(req.aluno, req.relatorio)) {
        setFlash(req, 'error', 'Envie o PDF do relatório antes de mandar ao orientador.');
        return res.redirect('/aluno/relatorio?etapa=pdf');
    }
    if (!await relatoriosModel.enviar(req.aluno.usuario_id, req.aluno.versao_estagio, req.aluno.nome)) {
        setFlash(req, 'error', 'Envie o PDF do relatório antes de mandar ao orientador.');
        return res.redirect('/aluno/relatorio?etapa=pdf');
    }
    await avisar('relatorio_enviado', req.aluno.usuario_id, req.aluno.orientador_id);
    const aviso = await avisarRelatorio('enviado', req.aluno.usuario_id);
    setFlash(req, 'success', 'Relatório enviado ao orientador para avaliação.' + textoDoAvisoRelatorio(aviso));
    res.redirect('/aluno/relatorio');
}

async function pdf(req, res) {
    const pdf = await pdfDoRelatorio(req.aluno, req.relatorio);
    if (!pdf) {
        setFlash(req, 'error', 'Ainda não há relatório para baixar.');
        return res.redirect('/aluno/relatorio');
    }
    return enviarPdf(res, 'Relatorio-Estagio', req.aluno.nome, pdf, { modo: 'inline' });
}

module.exports = { formulario, salvar, receberPdf, salvarArquivo, enviar, pdf };
