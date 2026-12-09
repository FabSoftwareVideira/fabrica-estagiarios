// Registro das atividades do estágio pelo estudante.
const { setFlash } = require('../../middleware/auth');
const { vozAtiva } = require('../../services/vozAtividade');
const { diaSugerido, horarioSugerido, descricoesRecentes } = require('../../utils/sugestaoAtividade');
const { avisar } = require('../../services/notificacoes');
const atividadesModel = require('../../models/atividades');
const { dataLocalIso, dataIsoValida, dataParaInput } = require('../../utils/datas');
const { DIAS_TRABALHO } = require('../../utils/horarioTrabalho');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { validarDadosAtividade } = require('../../services/validacaoAtividade');
const { dadosCalendario } = require('../../services/calendarioAtividades');

function redirecionarAtividadeComErro(req, res, mensagem, formData, atividadeId = null) {
    if (atividadeId) {
        req.session.editarAtividadeForm = { ...formData, atividadeId };
    } else {
        req.session.novaAtividadeForm = formData;
    }
    setFlash(req, 'error', mensagem);
    return res.redirect(atividadeId ? `/aluno/atividade/${atividadeId}/editar` : '/aluno/nova-atividade');
}

function obterFormData(body) {
    return {
        data: typeof body.data === 'string' ? body.data : '',
        hora_inicio: typeof body.hora_inicio === 'string' ? body.hora_inicio : '',
        hora_fim: typeof body.hora_fim === 'string' ? body.hora_fim : '',
        descricao: typeof body.descricao === 'string' ? body.descricao : '',
    };
}

// Só acessível enquanto o estágio puder receber alterações.
async function nova(req, res) {
    const devolvido = req.session.novaAtividadeForm; // envio com erro: volta como foi digitado
    const formData = devolvido || {};
    delete req.session.novaAtividadeForm;

    // ?data=AAAA-MM-DD (vindo do calendário do dashboard) pré-seleciona o dia
    if (!formData.data && dataIsoValida(String(req.query.data || ''))) {
        formData.data = req.query.data;
    }

    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    const horariosTrabalho = req.aluno.horario_trabalho || {};
    let horarioAutomatico = false;
    if (!devolvido) {
        formData.data ||= diaSugerido(horariosTrabalho, atividades);
        const horario = formData.data && horarioSugerido(formData.data, horariosTrabalho, atividades);
        if (horario) {
            Object.assign(formData, horario);
            horarioAutomatico = true;
        }
    }
    // o microfone fica bloqueado em todo o sistema, menos nesta tela
    if (vozAtiva()) res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.render('aluno_nova_atividade', {
        formData,
        voz: vozAtiva(),
        horarioAutomatico,
        descricoesRecentes: descricoesRecentes(atividades),
        calendario: dadosCalendario(atividades),
        horariosTrabalho,
        diasTrabalho: DIAS_TRABALHO,
        hoje: dataLocalIso(),
        modoEdicao: false,
        atividadeId: null,
        versaoEstagio: req.aluno.versao_estagio,
    });
}

async function criar(req, res) {
    if (!conferirFormulario(req, res, '/aluno/nova-atividade')) return;
    const formData = obterFormData(req.body);
    const validacao = await validarDadosAtividade(formData, req.session.user.id);
    if (validacao.erro) {
        return redirecionarAtividadeComErro(req, res, validacao.erro, formData);
    }

    const criada = await atividadesModel.criar({
        alunoId: req.session.user.id,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: formData.hora_fim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        empresaAtual: req.aluno.empresa,
        supervisorAtual: req.aluno.supervisor_id,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!criada) {
        return redirecionarAtividadeComErro(req, res, 'O estágio ou as atividades deste dia foram alterados. Confira os dados e tente novamente.', formData);
    }

    delete req.session.novaAtividadeForm;
    await avisar('atividades_novas', req.aluno.usuario_id, req.aluno.supervisor_id);
    setFlash(req, 'success', 'Atividade registrada com sucesso.');
    res.redirect('/aluno/atividades');
}

async function editar(req, res) {
    const formData = req.session.editarAtividadeForm?.atividadeId === req.atividade.id
        ? req.session.editarAtividadeForm
        : {
            data: dataParaInput(req.atividade.data),
            hora_inicio: String(req.atividade.hora_inicio || '').slice(0, 5),
            hora_fim: String(req.atividade.hora_fim || '').slice(0, 5),
            descricao: req.atividade.descricao,
        };
    formData.status_validacao = req.atividade.status_validacao;
    delete req.session.editarAtividadeForm;
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    res.render('aluno_nova_atividade', {
        formData,
        calendario: dadosCalendario(atividades),
        horariosTrabalho: req.aluno.horario_trabalho || {},
        diasTrabalho: DIAS_TRABALHO,
        hoje: dataLocalIso(),
        modoEdicao: true,
        atividadeId: req.atividade.id,
        versaoEstagio: req.aluno.versao_estagio,
    });
}

async function atualizar(req, res) {
    if (!conferirFormulario(req, res, `/aluno/atividade/${req.atividade.id}/editar`)) return;
    const formData = {
        ...obterFormData(req.body),
        status_validacao: req.atividade.status_validacao,
    };
    const validacao = await validarDadosAtividade(formData, req.session.user.id, req.atividade.id);
    if (validacao.erro) {
        return redirecionarAtividadeComErro(req, res, validacao.erro, formData, req.atividade.id);
    }

    const resultado = await atividadesModel.atualizar({
        atividadeId: req.atividade.id,
        alunoId: req.session.user.id,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: formData.hora_fim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividade) {
        const mensagem = resultado.motivo === 'limite_diario'
            ? 'A soma das atividades deste dia ultrapassa o limite de 6 horas.'
            : 'A atividade não pode mais ser alterada porque o estágio foi concluído, arquivado ou a atividade não foi encontrada.';
        setFlash(req, 'error', mensagem);
        return res.redirect('/aluno/dashboard?aba=atividades');
    }

    delete req.session.editarAtividadeForm;
    if (req.atividade.status_validacao !== 'pendente') await avisar('atividades_novas', req.aluno.usuario_id, req.aluno.supervisor_id);
    setFlash(req, 'success', req.atividade.status_validacao === 'pendente'
        ? 'Atividade atualizada.'
        : 'Atividade atualizada e enviada novamente para avaliação do supervisor.');
    res.redirect('/aluno/dashboard?aba=atividades');
}

async function excluir(req, res) {
    if (!conferirFormulario(req, res, '/aluno/dashboard?aba=atividades')) return;
    const resultado = await atividadesModel.excluir({
        atividadeId: req.atividade.id,
        alunoId: req.session.user.id,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividade) {
        setFlash(req, 'error', 'A atividade não pode ser excluída porque o estágio foi concluído, arquivado ou a atividade não foi encontrada.');
        return res.redirect('/aluno/dashboard?aba=atividades');
    }

    setFlash(req, 'success', 'Atividade excluída. As horas validadas foram removidas do total.');
    res.redirect('/aluno/dashboard?aba=atividades');
}

module.exports = { nova, criar, editar, atualizar, excluir };
