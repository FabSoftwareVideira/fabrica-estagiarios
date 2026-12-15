// Horas de um estágio anterior: pedir o aproveitamento e imprimir a ficha.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const desligamentosModel = require('../../models/desligamentos');
const { gerarFichaAcompanhamentoPdf } = require('../../services/fichaAcompanhamentoPdf');
const { enviarPdf } = require('../../utils/respostas');
const { idNaUrlValido } = require('../../utils/identificadores');

async function cancelarProprioEstagio(req, res) {
    const versao = req.body.versao_estagio;
    if (req.body.confirmar !== 'sim' || typeof versao !== 'string' || !/^\d+$/.test(versao)) {
        setFlash(req, 'error', 'Confirme o cancelamento do estágio no seu perfil.');
        return res.redirect('/perfil');
    }

    const aluno = req.aluno;
    try {
        await desligamentosModel.desligarPeloEstudante(req.session.user.id, versao);
    } catch (erro) {
        if (!erro.status) throw erro;
        setFlash(req, 'error', erro.message);
        return res.redirect('/perfil');
    }

    for (const tipo of ['atividades_novas', 'preencher_fac', 'relatorio_enviado']) await resolver(tipo, aluno.usuario_id);
    await avisar('desligamento', aluno.usuario_id, [aluno.orientador_id, aluno.supervisor_id], { setor: true, autor: req.session.user.id });
    setFlash(req, 'success', 'Estágio cancelado. Preencha a nova ficha e envie para aprovação.');
    return res.redirect('/aluno/estagio');
}

async function aproveitar(req, res) {
    if (!idNaUrlValido(req.params.id)) return res.status(404).send('Desligamento não encontrado.');
    try {
        await desligamentosModel.solicitar(req.params.id, req.session.user.id);
        const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
        await avisar('horas_solicitadas', aluno.usuario_id, aluno.orientador_id, { setor: true });
        setFlash(req, 'success', 'Solicitação registrada. Imprima a ficha, obtenha a assinatura do supervisor em todas as páginas e entregue à gestão ou ao orientador.');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
    }
    res.redirect('/aluno/dashboard?aba=fichas');
}

async function fichaAcompanhamento(req, res) {
    if (!idNaUrlValido(req.params.id)) return res.status(404).send('Desligamento não encontrado.');
    const desligamento = await desligamentosModel.buscar(req.params.id, req.session.user.id);
    if (!desligamento) return res.status(404).send('Desligamento não encontrado.');
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    const atividades = await desligamentosModel.atividades(desligamento.id, req.session.user.id);
    try {
        const bytes = await gerarFichaAcompanhamentoPdf({
            aluno: { ...aluno, empresa: desligamento.empresa, supervisor_nome: desligamento.supervisor_nome },
            atividades,
        });
        return enviarPdf(res, 'Ficha-Acompanhamento', aluno.nome, bytes);
    } catch (e) {
        console.error('[aluno/desligamento/ficha-acompanhamento] erro:', e.message);
        setFlash(req, 'error', 'Não foi possível gerar a ficha de acompanhamento. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
}

module.exports = { cancelarProprioEstagio, aproveitar, fichaAcompanhamento };
