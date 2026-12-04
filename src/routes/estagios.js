// Inclusão de estágios pelo setor de estágios (servidores e administradores).
// Fluxo em etapas (utils/inclusaoEstagio): estagiário → orientador → concedente
// → horários → revisão. O formulário pode ser salvo como rascunho em qualquer
// etapa e retomado depois, inclusive por outra pessoa do setor. As solicitações
// enviadas pelos estudantes também chegam aqui: o setor revisa e conclui.
// Montado dentro de /professor.
const router = require('express').Router();
const { setFlash } = require('../middleware/auth');
const alunosModel = require('../models/alunos');
const usuariosModel = require('../models/usuarios');
const rascunhosModel = require('../models/estagiosRascunhos');
const professoresModel = require('../models/professores');
const { veTodosOsEstagios } = require('../config/papeis');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../services/avisoConclusao');
const inclusao = require('../utils/inclusaoEstagio');

const { ETAPAS, idValido } = inclusao;

router.use('/estagios', (req, res, next) => {
    if (veTodosOsEstagios(req.session.user)) return next();
    setFlash(req, 'error', 'A inclusão de estágios é feita pelo setor de estágios.');
    return res.redirect('/professor/inicio');
});

// A solicitação de um estudante, se o rascunho for uma (para a tela mostrar de onde veio).
async function solicitacaoDoRascunho(rascunho) {
    if (!rascunho || !rascunho.aluno_id) return null;
    const aluno = await alunosModel.buscarPorUsuarioId(rascunho.aluno_id);
    return { nome: aluno ? aluno.nome : '', enviadoEm: rascunho.enviado_em };
}

async function renderizarFormulario(res, opcoes = {}, status = 200) {
    res.status(status).render('professor_estagio_form', await inclusao.montarTela(opcoes));
}

router.get('/estagios', async (req, res) => {
    const [rascunhos, solicitacoes] = await Promise.all([rascunhosModel.listar(), rascunhosModel.listarSolicitacoes()]);
    res.render('professor_estagios', { rascunhos, solicitacoes, etapas: ETAPAS });
});

router.get('/estagios/novo', async (req, res) => {
    const id = idValido(req.query.rascunho);
    if (!id) return renderizarFormulario(res);
    const rascunho = await rascunhosModel.buscar(id);
    // solicitação de estudante ainda não enviada é só dele
    if (!rascunho || (rascunho.aluno_id && !rascunho.enviado_em)) {
        setFlash(req, 'error', 'Rascunho não encontrado. Ele pode ter sido concluído ou excluído por outra pessoa do setor.');
        return res.redirect('/professor/estagios');
    }
    return renderizarFormulario(res, {
        dados: rascunho.dados, rascunhoId: String(rascunho.id), solicitacao: await solicitacaoDoRascunho(rascunho),
    });
});

// Salvar rascunho: aceita o formulário incompleto, em qualquer etapa.
router.post('/estagios/rascunho', async (req, res) => {
    const dados = inclusao.lerDados(req.body);
    const id = idValido(req.body.rascunho_id);
    let salvo = await rascunhosModel.salvar(id || null, req.session.user.id, dados);
    if (!salvo) salvo = await rascunhosModel.salvar(null, req.session.user.id, dados); // excluído enquanto era editado
    setFlash(req, 'success', 'Rascunho salvo. Você ou outra pessoa do setor pode continuar de onde parou.');
    res.redirect('/professor/estagios');
});

router.post('/estagios/rascunhos/:id/excluir', async (req, res) => {
    const id = idValido(req.params.id);
    const rascunho = id ? await rascunhosModel.buscar(id) : null;
    const excluido = rascunho ? await rascunhosModel.excluir(id) : false;
    setFlash(req, excluido ? 'success' : 'error', !excluido ? 'Rascunho não encontrado.'
        : (rascunho.aluno_id ? 'Solicitação excluída. O estudante pode preencher e enviar outra.' : 'Rascunho excluído.'));
    res.redirect('/professor/estagios');
});

// Concluir a inclusão: valida tudo, cria a conta do estudante se for novo e
// coloca o estágio em andamento, como na aprovação de cadastro.
router.post('/estagios', async (req, res) => {
    const dados = inclusao.lerDados(req.body);
    const rascunhoId = idValido(req.body.rascunho_id);
    const rascunho = rascunhoId ? await rascunhosModel.buscar(rascunhoId) : null;
    const devolver = async (erros) => renderizarFormulario(res, {
        dados, rascunhoId, erros, solicitacao: await solicitacaoDoRascunho(rascunho),
    }, 422);

    const { erros, aluno, complemento, horarioTrabalho } = await inclusao.validar(dados);
    if (erros.length) return devolver(erros);

    let alunoId = aluno ? aluno.usuario_id : null;
    try {
        if (!alunoId) {
            alunoId = await usuariosModel.criarContaAdministrada({
                nome: dados.nome, email: dados.email, conta: 'aluno', matricula: dados.matricula, curso: dados.curso,
            });
        }
        await alunosModel.atualizarEstagio(alunoId, {
            status: 'em_andamento',
            empresa: complemento.valores.empresa,
            dados: complemento.valores,
            supervisorId: dados.supervisor_id || null,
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

    if (complemento.valores.supervisorCpf) await professoresModel.definirCpf(dados.supervisor_id, complemento.valores.supervisorCpf);
    if (rascunhoId) await rascunhosModel.excluir(rascunhoId);
    // a solicitação do estudante, se houver, foi atendida
    await rascunhosModel.excluirDoAluno(alunoId);
    const aviso = await avisarConclusaoDasHoras(alunoId);
    setFlash(req, 'success', (dados.modo === 'novo'
        ? 'Estágio incluído e conta do estudante criada. O estudante entra com a conta Google deste e-mail e já pode registrar atividades.'
        : 'Estágio incluído. O estudante já pode registrar atividades.') + textoDoAviso(aviso));
    res.redirect(`/professor/aluno/${alunoId}`);
});

module.exports = router;
