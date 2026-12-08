// Desligamento de estagiários: registrar, aproveitar horas e reverter.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const desligamentosModel = require('../../models/desligamentos');
const { veTodosOsEstagios } = require('../../config/papeis');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../../services/avisoConclusao');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { idNaUrlValido } = require('../../utils/identificadores');

async function desligar(req, res) {
    req.aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!req.aluno) return res.status(404).send('Estudante não encontrado.');
    if (!conferirFormulario(req, res, `/professor/aluno/${req.params.id}`)) return;
    const motivo = String(req.body.motivo ?? '').trim();
    if (!motivo || motivo.length > 200) {
        setFlash(req, 'error', 'Informe o motivo do desligamento, com até 200 caracteres.');
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
    try {
        const resultado = await desligamentosModel.desligar(req.params.id, req.session.user.id,
            req.aluno.versao_estagio, veTodosOsEstagios(req.session.user), motivo);
        // o que estava pendente no estágio anterior deixa de valer
        for (const tipo of ['atividades_novas', 'preencher_fac', 'relatorio_enviado']) await resolver(tipo, req.aluno.usuario_id);
        await avisar('desligamento', req.aluno.usuario_id, req.aluno.orientador_id, { setor: true, autor: req.session.user.id });
        const aviso = resultado.bancaCancelada
            ? ' A banca agendada foi cancelada; avise os participantes por outro meio.' : '';
        setFlash(req, 'success', 'Desligamento registrado. Comunique o estudante por outro meio.' + aviso);
        return res.redirect(veTodosOsEstagios(req.session.user) ? `/professor/aluno/${req.params.id}` : '/professor/dashboard');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
}

async function confirmar(req, res) {
    if (!idNaUrlValido(req.params.desligamentoId)) return res.status(404).send('Desligamento não encontrado.');
    if (!req.body || req.body.ficha_assinada !== 'sim') {
        setFlash(req, 'error', 'Confirme o recebimento da ficha assinada em todas as páginas.');
        return res.redirect(`/professor/aluno/${req.params.id}`);
    }
    try {
        await desligamentosModel.confirmar(req.params.desligamentoId, req.params.id,
            req.session.user.id, veTodosOsEstagios(req.session.user));
        await resolver('horas_solicitadas', req.params.id);
        await avisar('horas_aproveitadas', req.params.id, req.params.id);
        setFlash(req, 'success', 'Horas validadas do estágio anterior aproveitadas.');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
    }
    return res.redirect(`/professor/aluno/${req.params.id}`);
}

async function reverter(req, res) {
    if (!idNaUrlValido(req.params.id)) return res.status(404).send('Desligamento não encontrado.');
    try {
        const resultado = await desligamentosModel.reverter(req.params.id, req.session.user.id, veTodosOsEstagios(req.session.user));
        await resolver('desligamento', resultado.alunoId);
        const horario = resultado.horarioRecuperado ? '' : ' A escala anterior não foi salva; peça ao orientador ou à gestão que a informe novamente.';
        const aviso = await avisarConclusaoDasHoras(resultado.alunoId);
        setFlash(req, 'success', 'Desligamento revertido. O estágio anterior foi retomado; eventual banca cancelada permanece cancelada.' + horario + textoDoAviso(aviso));
        return res.redirect(`/professor/aluno/${resultado.alunoId}`);
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect('/professor/dashboard');
    }
}

module.exports = { desligar, confirmar, reverter };
