// Validação das horas pelo supervisor do estagiário.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const atividadesModel = require('../../models/atividades');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../../services/avisoConclusao');

async function alterarValidacao(req, res, status) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }

    if (aluno.arquivado) {
        setFlash(req, 'error', 'Não é possível validar horas de um estágio arquivado.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado. Reabra a ata da banca para alterar validações.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (Number(aluno.supervisor_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Somente o supervisor atribuído ao estagiário pode validar ou invalidar as atividades.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    const resultado = await atividadesModel.definirValidacao({
        atividadeId: req.params.atividadeId,
        alunoId: req.params.id,
        status,
        validadorId: req.session.user.id,
    });

    if (!resultado) {
        setFlash(req, 'error', 'Atividade não encontrada para este aluno.');
        return res.redirect('/professor/aluno/' + req.params.id);
    }

    if (resultado.bloqueadoPelaFac) {
        setFlash(req, 'error', 'A FAC já foi registrada com estas horas. Atividades validadas não podem mais ser invalidadas. Se houver erro, procure o setor de estágios.');
        return res.redirect('/professor/aluno/' + req.params.id + '?aba=atividades');
    }

    await resolver('atividades_novas', aluno.usuario_id);
    await avisar(`atividade_${status}`, aluno.usuario_id, aluno.usuario_id);
    if (status === 'validada') {
        if (resultado.status === 'concluido' && aluno.status !== 'concluido') {
            const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
            setFlash(req, 'success', 'Horas validadas! O estagiário completou a carga horária e o estágio foi concluído.' + textoDoAviso(aviso));
        } else {
            setFlash(req, 'success', 'Atividade validada com sucesso.');
        }
    } else if (resultado.status === 'em_andamento' && aluno.status === 'concluido') {
        setFlash(req, 'success', 'Atividade invalidada. O estagiário voltou para "Em andamento" e deverá registrar outra atividade.');
    } else {
        setFlash(req, 'success', 'Atividade invalidada. Essas horas não contam mais para a conclusão.');
    }

    res.redirect('/professor/aluno/' + req.params.id);
}

const validar = (req, res) => alterarValidacao(req, res, 'validada');
const invalidar = (req, res) => alterarValidacao(req, res, 'invalidada');

module.exports = { validar, invalidar };
