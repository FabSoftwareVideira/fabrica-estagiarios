// Inclusão de estágios pelo setor de estágios (servidores e administradores).
// Fluxo em etapas (utils/inclusaoEstagio): estagiário → orientador → concedente
// → horários → revisão. O formulário pode ser salvo como rascunho em qualquer
// etapa e retomado depois, inclusive por outra pessoa do setor. As solicitações
// enviadas pelos estudantes também chegam aqui: o setor revisa e conclui, e o
// orientador escolhido pelo estudante pode revisar e concluir só a dele.
const { setFlash } = require('../../middleware/auth');
const { avisar, resolver, avisarResponsaveis } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const usuariosModel = require('../../models/usuarios');
const rascunhosModel = require('../../models/estagiosRascunhos');
const professoresModel = require('../../models/professores');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../../services/avisoConclusao');
const inclusao = require('../../utils/inclusaoEstagio');
const { veTodosOsEstagios } = require('../../config/papeis');
const { emailReservado, MENSAGEM_EMAIL_RESERVADO } = require('../../services/papeisDaConta');
const supervisorNovo = require('../../utils/supervisorNovo');
const { avisarAcessoSupervisor } = require('../../services/acessoSupervisor');

const { ETAPAS, idValido } = inclusao;

// O setor e o administrador abrem tudo; o orientador, só a solicitação enviada
// que o indica como orientador.
async function permitirOrientadorEscolhido(req, res, next) {
    if (veTodosOsEstagios(req.session.user)) return next();
    const id = idValido(req.method === 'POST' ? req.body.rascunho_id : req.query.rascunho);
    const rascunho = id ? await rascunhosModel.buscarDoSetor(id) : null;
    if (rascunho && rascunho.aluno_id && String(rascunho.dados.orientador_id) === String(req.session.user.id)) {
        req.solicitacao = rascunho;
        return next();
    }
    setFlash(req, 'error', id
        ? 'Esta solicitação já foi aprovada, foi alterada pelo estudante ou não é sua para aprovar.'
        : 'A inclusão de estágios é feita pelo setor de estágios.');
    return res.redirect(id ? '/professor/dashboard' : '/professor/inicio');
}

// A solicitação de um estudante, se o rascunho for uma (para a tela mostrar de onde veio).
async function solicitacaoDoRascunho(rascunho, user) {
    if (!rascunho || !rascunho.aluno_id) return null;
    const aluno = await alunosModel.buscarPorUsuarioId(rascunho.aluno_id);
    return {
        nome: aluno ? aluno.nome : '', enviadoEm: rascunho.enviado_em, aluno,
        doOrientador: veTodosOsEstagios(user) ? null : user.id,
    };
}

async function renderizarFormulario(res, opcoes = {}, status = 200) {
    res.status(status).render('professor_estagio_form', await inclusao.montarTela(opcoes));
}

async function listar(req, res) {
    const [rascunhos, solicitacoes] = await Promise.all([rascunhosModel.listar(), rascunhosModel.listarSolicitacoes()]);
    res.render('professor_estagios', { rascunhos, solicitacoes, etapas: ETAPAS });
}

async function formulario(req, res) {
    const id = idValido(req.query.rascunho);
    if (!id) return renderizarFormulario(res);
    const rascunho = await rascunhosModel.buscarDoSetor(id);
    if (!rascunho) {
        setFlash(req, 'error', 'Rascunho não encontrado. Ele pode ter sido concluído ou excluído por outra pessoa do setor.');
        return res.redirect('/professor/estagios');
    }
    return renderizarFormulario(res, {
        dados: rascunho.dados, rascunhoId: String(rascunho.id), solicitacao: await solicitacaoDoRascunho(rascunho, req.session.user),
    });
}

// Salvar rascunho: aceita o formulário incompleto, em qualquer etapa.
async function salvarRascunho(req, res) {
    const dados = inclusao.lerDados(req.body);
    const id = idValido(req.body.rascunho_id);
    let salvo = await rascunhosModel.salvar(id || null, req.session.user.id, dados);
    if (!salvo) salvo = await rascunhosModel.salvar(null, req.session.user.id, dados); // excluído enquanto era editado
    setFlash(req, 'success', 'Rascunho salvo. Você ou outra pessoa do setor pode continuar de onde parou.');
    res.redirect('/professor/estagios');
}

async function excluirRascunho(req, res) {
    const id = idValido(req.params.id);
    const rascunho = id ? await rascunhosModel.buscarDoSetor(id) : null;
    const excluido = rascunho ? await rascunhosModel.excluir(id) : false;
    if (excluido && rascunho.aluno_id) await resolver('estagio_solicitado', rascunho.aluno_id);
    setFlash(req, excluido ? 'success' : 'error', !excluido ? 'Rascunho não encontrado.'
        : (rascunho.aluno_id ? 'Solicitação excluída. O estudante pode preencher e enviar outra.' : 'Rascunho excluído.'));
    res.redirect('/professor/estagios');
}

// Concluir a inclusão: valida tudo, cria a conta do estudante se for novo e
// coloca o estágio em andamento, como na aprovação de cadastro.
async function concluir(req, res) {
    const dados = inclusao.lerDados(req.body);
    const informado = idValido(req.body.rascunho_id);
    const rascunho = req.solicitacao || (informado ? await rascunhosModel.buscarDoSetor(informado) : null);
    const rascunhoId = rascunho ? String(rascunho.id) : '';
    if (rascunho?.dados.ficha && !dados.ficha) return res.redirect(`/professor/estagios/novo?rascunho=${rascunhoId}`);
    const devolver = async (erros) => renderizarFormulario(res, {
        dados, rascunhoId, erros, solicitacao: await solicitacaoDoRascunho(rascunho, req.session.user),
    }, 422);
    // o orientador aprova só o estudante da solicitação, e como orientador dele
    const gestor = veTodosOsEstagios(req.session.user);
    if (!gestor) Object.assign(dados, { modo: 'existente', aluno_id: String(rascunho.aluno_id), orientador_id: String(req.session.user.id) });

    if (!gestor && dados.ficha) {
        dados.ficha.documento = rascunho.dados.ficha?.documento || '';
        dados.ficha.dadosPessoais = rascunho.dados.ficha?.dadosPessoais || null;
        dados.orientador_nome = '';
    }

    const { erros, aluno, complemento, horarioTrabalho, novoSupervisor } = await inclusao.validar(dados);
    if (dados.modo === 'novo' && emailReservado(req.session.user, dados.email)) erros.push(MENSAGEM_EMAIL_RESERVADO);
    if (erros.length) return devolver(erros);

    let alunoId = aluno ? aluno.usuario_id : null;
    let supervisorId = dados.supervisor_id || null;
    // supervisor sem cadastro: a conta é criada agora. Pelo setor, já aprovada;
    // pelo orientador, pendente até o setor aprovar.
    let supervisorCriado = null;
    try {
        if (novoSupervisor) {
            supervisorCriado = await supervisorNovo.criarOuVincular(novoSupervisor, { empresa: complemento.valores.empresa, aprovar: gestor });
            supervisorId = supervisorCriado.id;
        }
        if (!alunoId) {
            alunoId = await usuariosModel.criarContaAdministrada({
                nome: dados.nome, email: dados.email, conta: 'aluno', matricula: dados.matricula, curso: dados.curso,
            });
        }
        await alunosModel.atualizarEstagio(alunoId, {
            status: 'em_andamento',
            empresa: complemento.valores.empresa,
            dados: complemento.valores,
            supervisorId,
            orientadorId: dados.orientador_id,
            cargaHoraria: Number(dados.carga_horaria),
            horarioTrabalho,
            statusAnterior: 'lista_espera',
            versaoAnterior: aluno ? aluno.versao_estagio : 0,
        });
    } catch (err) {
        console.error('[professor/estagios] erro ao incluir estágio:', err.message);
        return devolver([err.status ? err.message : (err.code === '23505' ? 'O e-mail ou a matrícula já está em uso.' : 'Não foi possível incluir o estágio. Tente novamente.')]);
    }

    if (complemento.valores.supervisorCpf && dados.supervisor_id) await professoresModel.definirCpf(dados.supervisor_id, complemento.valores.supervisorCpf, { substituir: gestor });
    if (rascunhoId) await rascunhosModel.excluir(rascunhoId);
    // a solicitação do estudante, se houver, foi atendida
    await rascunhosModel.excluirDoAluno(alunoId);
    await resolver('estagio_solicitado', alunoId);
    await avisar('estagio_aprovado', alunoId, alunoId);
    await avisarResponsaveis(alunoId, { supervisorId, orientadorId: dados.orientador_id }, {}, req.session.user.id);
    let textoSupervisor = '';
    if (supervisorCriado && supervisorCriado.pendente) {
        await avisar('supervisor_pendente', alunoId, [], { setor: true, autor: req.session.user.id });
        textoSupervisor = ` O supervisor ${novoSupervisor.nome} foi cadastrado e aguarda a aprovação da conta pelo setor de estágios; até lá, ele não entra no sistema.`;
    } else if (supervisorCriado) {
        const enviado = await avisarAcessoSupervisor(supervisorId);
        textoSupervisor = ` O supervisor ${novoSupervisor.nome} foi cadastrado${enviado.ok && !enviado.desativado ? ' e recebeu um e-mail com o acesso' : ''}.`;
    }
    const aviso = await avisarConclusaoDasHoras(alunoId);
    setFlash(req, 'success', (dados.modo === 'novo'
        ? 'Estágio incluído e conta do estudante criada. O estudante entra com a conta Google deste e-mail e já pode registrar atividades.'
        : 'Estágio incluído. O estudante já pode registrar atividades.') + textoSupervisor + textoDoAviso(aviso));
    res.redirect(`/professor/aluno/${alunoId}`);
}

module.exports = { permitirOrientadorEscolhido, listar, formulario, salvarRascunho, excluirRascunho, concluir };
