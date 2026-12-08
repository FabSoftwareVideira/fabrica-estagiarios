// Relatório de estágio visto pelo orientador e pela gestão.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver } = require('../../services/notificacoes');
const bancasModel = require('../../models/bancas');
const relatoriosModel = require('../../models/relatorios');
const { pdfDoRelatorio } = require('../../services/relatorioPdf');
const { avisarRelatorio } = require('../../services/avisoRelatorio');
const { notificarBanca } = require('../../services/conviteBanca');
const { SITUACOES_RELATORIO, SECOES_EMPRESA, SECOES_FINAIS, LIMITES } = require('../../config/relatorio');
const { enviarPdf } = require('../../utils/respostas');

// ── Relatório descritivo de estágio ──────────────────────────────────────
// Quem vê o estudante consulta; só o orientador aprova ou devolve.
async function mostrar(req, res) {
    const { aluno } = req;
    const relatorio = await relatoriosModel.buscar(aluno.usuario_id, aluno.versao_estagio);
    const ehOrientador = Number(aluno.orientador_id) === Number(req.session.user.id);
    res.render('professor_relatorio', {
        aluno, relatorio, ehOrientador,
        podeAvaliar: Boolean(ehOrientador && relatorio && relatorio.situacao === 'enviado' && !aluno.encerrado_em && !aluno.arquivado),
        SITUACOES_RELATORIO, SECOES_EMPRESA, SECOES_FINAIS, LIMITES,
    });
}

async function avaliar(req, res) {
    const { aluno } = req;
    const voltar = `/professor/aluno/${aluno.usuario_id}/relatorio`;
    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o professor orientador do estagiário avalia o relatório.');
        return res.redirect('/professor/aluno/' + aluno.usuario_id);
    }
    if (aluno.encerrado_em || aluno.arquivado) {
        setFlash(req, 'error', 'O estágio está encerrado: o relatório não pode mais ser avaliado.');
        return res.redirect(voltar);
    }
    const decisao = req.body.decisao;
    const parecer = String(req.body.parecer ?? '').replace(/\r\n/g, '\n').trim();
    if (decisao !== 'aprovar' && decisao !== 'devolver') {
        setFlash(req, 'error', 'Escolha aprovar ou devolver o relatório.');
        return res.redirect(voltar);
    }
    if (parecer.length > LIMITES.parecer) {
        setFlash(req, 'error', `O parecer pode ter até ${LIMITES.parecer} caracteres.`);
        return res.redirect(voltar);
    }
    if (decisao === 'devolver' && !parecer) {
        setFlash(req, 'error', 'Para devolver o relatório, escreva o que o estudante precisa ajustar.');
        return res.redirect(voltar);
    }
    const avaliado = await relatoriosModel.avaliar(aluno.usuario_id, aluno.versao_estagio, {
        aprovado: decisao === 'aprovar', parecer, orientadorId: req.session.user.id, orientadorNome: req.session.user.nome,
    });
    if (!avaliado) {
        setFlash(req, 'error', 'Este relatório não está aguardando avaliação.');
        return res.redirect(voltar);
    }
    await resolver('relatorio_enviado', aluno.usuario_id);
    await avisar('relatorio_avaliado', aluno.usuario_id, aluno.usuario_id, { detalhe: avaliado.situacao });
    const aviso = await avisarRelatorio(avaliado.situacao, aluno.usuario_id, { parecer });
    let textoAviso = aviso.desativado ? '' : (aviso.ok ? ' O estudante foi avisado por e-mail.' : ' Não foi possível avisar o estudante por e-mail.');
    let textoBanca = ' Ele será anexado ao convite da banca.';
    if (decisao === 'aprovar') {
        const banca = await bancasModel.buscarPorAluno(aluno.usuario_id);
        if (banca && ['agendada', 'remarcada'].includes(banca.situacao)) {
            const envio = await notificarBanca(banca, 'relatorio');
            textoBanca = envio.desativado ? ' A banca já está marcada: o relatório fica disponível aos participantes pelo sistema.'
                : (envio.ok ? ' A banca já está marcada: o relatório foi enviado aos participantes.' : ' Não foi possível enviar o relatório aos participantes da banca por e-mail.');
        }
    }
    setFlash(req, 'success', (decisao === 'aprovar'
        ? 'Relatório aprovado.' + textoBanca
        : 'Relatório devolvido para ajustes.') + textoAviso);
    return res.redirect(voltar);
}

async function pdf(req, res) {
    const relatorio = await relatoriosModel.buscar(req.aluno.usuario_id, req.aluno.versao_estagio);
    try {
        const bytes = await pdfDoRelatorio(req.aluno, relatorio);
        if (!bytes) {
            setFlash(req, 'error', 'O estudante ainda não fez o relatório.');
            return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
        }
        return enviarPdf(res, 'Relatorio-Estagio', req.aluno.nome, bytes, { modo: 'inline' });
    } catch (err) {
        console.error('[professor/relatorio/pdf] erro:', err.message);
        setFlash(req, 'error', 'Não foi possível abrir o PDF do relatório.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
}

module.exports = { mostrar, avaliar, pdf };
