// Aprovação de cadastros da lista de espera e novo estágio depois de um desligamento.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver, avisarResponsaveis } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const desligamentosModel = require('../../models/desligamentos');
const concedentesModel = require('../../models/concedentes');
const rascunhosModel = require('../../models/estagiosRascunhos');
const dadosEstagio = require('../../utils/dadosEstagio');
const { formatarDocumento } = require('../../utils/documento');
const usuariosModel = require('../../models/usuarios');
const professoresModel = require('../../models/professores');
const { DIAS_TRABALHO, validarHorarioTrabalho } = require('../../utils/horarioTrabalho');
const { validarResponsaveis } = require('../../utils/responsaveis');
const { veTodosOsEstagios } = require('../../config/papeis');
const { lerCargaHoraria } = require('../../utils/acessoAluno');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../../services/avisoConclusao');
const { conferirFormulario } = require('../../utils/versaoEstagio');

// Aprovar um cadastro da lista de espera é do setor de estágios (e do
// administrador). Depois de um desligamento, o orientador também cadastra o
// novo estágio do estudante.
function podeCadastrarEstagio(user, aluno, desligamentos) {
    if (veTodosOsEstagios(user)) return true;
    return desligamentos.length > 0 && Number(aluno.orientador_id) === Number(user.id);
}

// Tela de aprovação (ou de novo estágio depois de um desligamento). Depois de um
// erro, volta com o que foi digitado e com as mensagens, na primeira etapa com problema.
async function renderizarAprovacao(res, aluno, desligamentos, { valores = null, erros = [], etapaInicial = 0, status = 200 } = {}) {
    const [professores, supervisores, supervisoresInternos, concedentes, pedido] = await Promise.all([
        usuariosModel.listarProfessores(),
        usuariosModel.listarSupervisores(),
        usuariosModel.listarSupervisoresInternos(),
        concedentesModel.listarParaSelecao(),
        rascunhosModel.buscarDoAluno(aluno.usuario_id),
    ]);
    // o estudante enviou a própria solicitação: o setor pode revisá-la já preenchida
    const solicitacao = pedido && pedido.enviado_em ? { id: pedido.id, enviadoEm: pedido.enviado_em } : null;
    // o estudante pode já ter informado o ano/auxílio num estágio anterior
    const campos = valores || { ...dadosEstagio.camposDoAluno(aluno), concedente_id: '', atividades_previstas: '', tipo_estagio: '', remunerado: '',
        carga_horaria: aluno.carga_horaria || 60 };
    res.status(status).render('professor_cadastro_aluno', {
        aluno, professores, supervisores, supervisoresInternos, concedentes, desligamentos, diasTrabalho: DIAS_TRABALHO,
        valores: campos, erros, etapaInicial, solicitacao,
        anosCurso: dadosEstagio.ANOS_CURSO, tiposEstagio: dadosEstagio.TIPOS_ESTAGIO,
        limiteAtividades: dadosEstagio.LIMITE_ATIVIDADES, minimoAtividades: dadosEstagio.MINIMO_ATIVIDADES, formatarDocumento,
    });
}

// nesta tela, o curso fica com o estagiário e o tipo do estágio, com a concedente
const ETAPAS_APROVACAO = { estagiario: 0, curso: 0, orientador: 1, concedente: 2, estagio: 2, horarios: 3 };

// Quadro de horários como foi digitado (para devolver ao formulário depois de um erro).
function horarioDigitado(body, dias) {
    const horario = {};
    for (const dia of dias) {
        const inicio = typeof body[`horario_inicio_${dia}`] === 'string' ? body[`horario_inicio_${dia}`] : '';
        const fim = typeof body[`horario_fim_${dia}`] === 'string' ? body[`horario_fim_${dia}`] : '';
        if (/^[1-6]$/.test(String(dia))) horario[dia] = { inicio, fim };
    }
    return horario;
}

async function formulario(req, res) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno || aluno.status !== 'lista_espera') {
        setFlash(req, 'error', 'Solicitação não encontrada ou já avaliada.');
        return res.redirect('/professor/dashboard');
    }
    const desligamentos = await desligamentosModel.listar(aluno.usuario_id);
    if (!podeCadastrarEstagio(req.session.user, aluno, desligamentos)) {
        setFlash(req, 'error', desligamentos.length
            ? 'Apenas o orientador ou a gestão pode cadastrar o novo estágio.'
            : 'A aprovação de cadastros da lista de espera é feita pelo setor de estágios.');
        return res.redirect('/professor/dashboard');
    }
    return renderizarAprovacao(res, aluno, desligamentos);
}

async function aprovar(req, res) {
    const { supervisor_id, orientador_id, carga_horaria } = req.body;
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno || aluno.status !== 'lista_espera') {
        setFlash(req, 'error', 'Solicitação não encontrada ou já avaliada.');
        return res.redirect('/professor/dashboard');
    }
    req.aluno = aluno;
    if (!conferirFormulario(req, res, `/professor/cadastro-aluno/${req.params.id}`)) return;
    const desligamentos = await desligamentosModel.listar(aluno.usuario_id);
    if (!podeCadastrarEstagio(req.session.user, aluno, desligamentos)) {
        setFlash(req, 'error', desligamentos.length
            ? 'Apenas o orientador ou a gestão pode cadastrar o novo estágio.'
            : 'A aprovação de cadastros da lista de espera é feita pelo setor de estágios.');
        return res.redirect('/professor/dashboard');
    }

    const pedido = await rascunhosModel.buscarDoAluno(aluno.usuario_id);
    if (pedido?.enviado_em && pedido.dados.ficha) {
        return res.redirect(`/professor/estagios/novo?rascunho=${pedido.id}`);
    }

    const campos = { ...dadosEstagio.lerCampos(req.body), orientador_id: orientador_id || '', supervisor_id: supervisor_id || '',
        carga_horaria: typeof carga_horaria === 'string' ? carga_horaria : '' };
    const erros = [];
    let etapaInicial = null;
    const errar = (etapa, mensagem) => {
        erros.push(mensagem);
        if (etapaInicial === null) etapaInicial = ETAPAS_APROVACAO[etapa];
    };

    // o orientador é obrigatório na aprovação: sem ele o estudante some do
    // painel dos professores comuns. O supervisor pode ser definido depois.
    if (!orientador_id) errar('orientador', 'Selecione o professor orientador para aprovar o cadastro.');
    const erroResponsaveis = await validarResponsaveis(supervisor_id, orientador_id);
    if (erroResponsaveis) errar(supervisor_id ? 'concedente' : 'orientador', erroResponsaveis);

    const complemento = await dadosEstagio.validarDadosEstagio(campos, { supervisorId: supervisor_id || null });
    complemento.erros.forEach((e) => errar(e.etapa, e.mensagem));

    const cargaHoraria = lerCargaHoraria(carga_horaria);
    if (cargaHoraria === null) errar('concedente', 'Informe a carga horária total em horas inteiras, de 1 a 9999.');

    // o quadro de horários é opcional: sem dia marcado, fica vazio
    const diasMarcados = [].concat(req.body.dias_trabalho || []).filter(Boolean);
    const { horarioTrabalho, erro: erroHorario } = diasMarcados.length
        ? validarHorarioTrabalho(diasMarcados, req.body)
        : { horarioTrabalho: {} };
    if (erroHorario) errar('horarios', erroHorario);

    const devolver = (mensagens, etapa) => renderizarAprovacao(res, aluno, desligamentos, {
        valores: { ...campos, horarioTrabalho: horarioDigitado(req.body, diasMarcados) },
        erros: mensagens, etapaInicial: etapa ?? 0, status: 422,
    });
    if (erros.length) return devolver(erros, etapaInicial);

    try {
        await alunosModel.atualizarEstagio(req.params.id, {
            status: 'em_andamento', empresa: complemento.valores.empresa, supervisorId: supervisor_id || null,
            orientadorId: orientador_id || null, cargaHoraria, horarioTrabalho, statusAnterior: 'lista_espera',
            versaoAnterior: aluno.versao_estagio, dados: complemento.valores,
        });
    } catch (e) {
        if (!e.status) throw e;
        return devolver([e.message], ETAPAS_APROVACAO.concedente);
    }
    if (complemento.valores.supervisorCpf) {
        await professoresModel.definirCpf(supervisor_id, complemento.valores.supervisorCpf, { substituir: veTodosOsEstagios(req.session.user) });
    }
    // a solicitação do estudante, se houver, foi atendida
    await rascunhosModel.excluirDoAluno(aluno.usuario_id);
    await resolver('estagio_solicitado', aluno.usuario_id);
    await avisar('estagio_aprovado', aluno.usuario_id, aluno.usuario_id);
    await avisarResponsaveis(aluno.usuario_id, { supervisorId: supervisor_id, orientadorId: orientador_id }, {}, req.session.user.id);

    // horas aproveitadas de um estágio anterior podem já cumprir a carga
    const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
    setFlash(req, 'success', 'Cadastro aprovado! O estagiário já pode registrar atividades.' + textoDoAviso(aviso));
    res.redirect('/professor/dashboard');
}

module.exports = { formulario, aprovar };
