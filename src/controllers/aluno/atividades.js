// Registro das atividades do estágio pelo estudante.
const { setFlash } = require('../../middleware/auth');
const { diaSugerido, horarioSugerido, descricoesRecentes } = require('../../utils/sugestaoAtividade');
const { avisar } = require('../../services/notificacoes');
const atividadesModel = require('../../models/atividades');
const { dataLocalIso, dataIsoValida, dataParaInput, formatarDataBr } = require('../../utils/datas');
const { escalaDoAluno, turnosNaData, fimNoCampo } = require('../../public/js/escala-atividade');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { validarDadosAtividade, mensagensBloqueio } = require('../../services/validacaoAtividade');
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

function lerDatas(body, data) {
    if (body.datas_atividade === undefined) return data ? [data] : [];
    try {
        const datas = JSON.parse(body.datas_atividade);
        if (Array.isArray(datas) && datas.every(dia => typeof dia === 'string' && dataIsoValida(dia))) {
            return [...new Set(datas)].sort();
        }
    } catch {
        // O estado da seleção precisa vir do calendário.
    }
    return null;
}

// Só acessível enquanto o estágio puder receber alterações.
async function nova(req, res) {
    const escalaRegistrada = escalaDoAluno(req.aluno);
    const data = req.query.data;
    const dataEscolhida = typeof data === 'string' && dataIsoValida(data) && turnosNaData(escalaRegistrada, data).length;
    // Uma data escolhida no calendário inicia um formulário para aquele dia.
    const devolvido = dataEscolhida ? null : req.session.novaAtividadeForm;
    const formData = devolvido || (dataEscolhida ? { data } : {});
    delete req.session.novaAtividadeForm;

    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    let horarioAutomatico = false;
    if (!devolvido) {
        formData.data ||= diaSugerido(escalaRegistrada, atividades);
        const horario = formData.data && horarioSugerido(formData.data, escalaRegistrada, atividades);
        if (horario) {
            Object.assign(formData, horario);
            horarioAutomatico = true;
        }
    }
    res.render('aluno_nova_atividade', {
        formData: { ...formData, hora_fim: fimNoCampo(formData.hora_fim) },
        datasSelecionadas: formData.datas || (formData.data ? [formData.data] : []),
        horarioAutomatico,
        descricoesRecentes: descricoesRecentes(atividades),
        calendario: dadosCalendario(atividades),
        escalaRegistrada,
        hoje: dataLocalIso(),
        modoEdicao: false,
        atividadeId: null,
        versaoEstagio: req.aluno.versao_estagio,
    });
}

async function criar(req, res) {
    if (!conferirFormulario(req, res, '/aluno/nova-atividade')) return;
    const formData = obterFormData(req.body);
    const datas = lerDatas(req.body, formData.data);
    if (!datas?.length) {
        formData.datas = [];
        return redirecionarAtividadeComErro(req, res, 'Selecione ao menos uma data válida no calendário.', formData);
    }
    formData.datas = datas;
    if (!datas.includes(formData.data)) formData.data = datas[0];
    const erroDoDia = (data, mensagem) => datas.length > 1 ? formatarDataBr(data) + ' — ' + mensagem : mensagem;
    let validacao;
    for (const data of datas) {
        validacao = await validarDadosAtividade({ ...formData, data }, req.aluno);
        if (validacao.erro) return redirecionarAtividadeComErro(req, res, erroDoDia(data, validacao.erro), formData);
    }

    const resultado = await atividadesModel.criarEmLote({
        alunoId: req.session.user.id,
        datas,
        horaInicio: formData.hora_inicio,
        horaFim: validacao.horaFim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        empresaAtual: req.aluno.empresa,
        supervisorAtual: req.aluno.supervisor_id,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividades.length) {
        const mensagem = mensagensBloqueio[resultado.motivo];
        return redirecionarAtividadeComErro(req, res, mensagem ? erroDoDia(resultado.data, mensagem)
            : 'O estágio ou as atividades foram alterados. Confira os dados e tente novamente.', formData);
    }

    delete req.session.novaAtividadeForm;
    await avisar('atividades_novas', req.aluno.usuario_id, req.aluno.supervisor_id);
    setFlash(req, 'success', datas.length === 1 ? 'Atividade registrada com sucesso.'
        : datas.length + ' atividades registradas com sucesso.');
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
        formData: { ...formData, hora_fim: fimNoCampo(formData.hora_fim) },
        calendario: dadosCalendario(atividades),
        escalaRegistrada: escalaDoAluno(req.aluno),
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
    const validacao = await validarDadosAtividade(formData, req.aluno, req.atividade.id);
    if (validacao.erro) {
        return redirecionarAtividadeComErro(req, res, validacao.erro, formData, req.atividade.id);
    }

    const resultado = await atividadesModel.atualizar({
        atividadeId: req.atividade.id,
        alunoId: req.session.user.id,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: validacao.horaFim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividade) {
        const mensagem = mensagensBloqueio[resultado.motivo]
            ? mensagensBloqueio[resultado.motivo]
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
