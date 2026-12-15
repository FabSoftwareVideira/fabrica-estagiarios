// Cadastro do estágio pelo próprio estudante que já tem conta: corrigir a
// solicitação enviada ou cadastrar o estágio novo depois de um desligamento.
// Mesma tela da inclusão feita pelo setor de estágios. Quem aprova é o orientador
// escolhido, o setor ou o administrador. Ele não cadastra concedente; escolhe uma
// das cadastradas pelo setor. O primeiro cadastro fica em controllers/conta/cadastro.
const { setFlash, aguardandoAprovacao } = require('../../middleware/auth');
const rascunhosEstagioModel = require('../../models/estagiosRascunhos');
const usuariosModel = require('../../models/usuarios');
const concedentesModel = require('../../models/concedentes');
const inclusaoEstagio = require('../../utils/inclusaoEstagio');
const { avisarOrientador } = require('../../services/avisoSolicitacao');
const { avisar, resolver } = require('../../services/notificacoes');

async function telaDoEstudante(req, res, { dados, erros = [], status = 200 } = {}) {
    const pedido = await rascunhosEstagioModel.buscarDoAluno(req.aluno.usuario_id);
    const novoEstagio = !await aguardandoAprovacao(req.aluno);
    const locais = await inclusaoEstagio.montarTela({
        dados: dados || (pedido ? pedido.dados : {}),
        erros,
        estudante: { ...req.aluno, novoEstagio, solicitacaoEnviadaEm: pedido ? pedido.enviado_em : null },
    });
    res.status(status).render('professor_estagio_form', locais);
}

function formulario(req, res) {
    return telaDoEstudante(req, res);
}

async function enviar(req, res) {
    // o estudante só cadastra o próprio estágio
    const dados = { ...inclusaoEstagio.lerDados(req.body), modo: 'existente', aluno_id: String(req.aluno.usuario_id) };
    const pedido = await rascunhosEstagioModel.buscarDoAluno(req.aluno.usuario_id);
    const pendente = await aguardandoAprovacao(req.aluno);
    if (pedido?.dados.ficha && !dados.ficha) {
        return telaDoEstudante(req, res, { erros: ['Reabra a ficha para editar a solicitação completa.'], status: 422 });
    }

    if (req.body.acao === 'rascunho' && !(pedido && pedido.enviado_em)) {
        await rascunhosEstagioModel.salvarDoAluno(req.aluno.usuario_id, dados, false);
        setFlash(req, 'success', 'Rascunho salvo. Continue quando quiser e envie para aprovação.');
        return res.redirect(pendente ? '/aluno/estagio' : '/aluno/dashboard');
    }

    const novoEstagio = !pendente;
    const { erros } = await inclusaoEstagio.validar(dados, { doEstudante: true, exigirFicha: novoEstagio, novosDadosAcademicos: novoEstagio });
    if (erros.length) return telaDoEstudante(req, res, { dados, erros, status: 422 });

    try {
        const salvo = await rascunhosEstagioModel.salvarDoAluno(req.aluno.usuario_id, dados, true, novoEstagio ? {
            matricula: dados.matricula, curso: dados.curso, versaoEstagio: req.aluno.versao_estagio,
        } : null);
        if (!salvo) return telaDoEstudante(req, res, { dados, erros: ['O estágio mudou enquanto você preenchia a ficha. Confira a situação antes de tentar novamente.'], status: 409 });
    } catch (erro) {
        if (erro.code !== '23505' || erro.constraint !== 'alunos_matricula_key') throw erro;
        return telaDoEstudante(req, res, { dados, erros: ['Essa matrícula já está vinculada a outro estudante.'], status: 422 });
    }
    const reenvio = Boolean(pedido && pedido.enviado_em);
    // reenvio para o mesmo orientador não repete o aviso
    if (!reenvio || String(pedido.dados.orientador_id) !== dados.orientador_id) {
        await resolver('estagio_solicitado', req.aluno.usuario_id);
        await avisar('estagio_solicitado', req.aluno.usuario_id, dados.orientador_id, { setor: true });
        await avisarOrientador(req.aluno.usuario_id);
    }
    setFlash(req, 'success', reenvio ? 'Alterações enviadas. Aguarde a aprovação.' : 'Solicitação enviada! Agora é só aguardar a aprovação.');
    return res.redirect(pendente ? '/aluno/aguardando' : '/aluno/dashboard');
}

// Única tela (além do próprio cadastro) de quem ainda não foi aprovado.
async function aguardando(req, res) {
    if (!await aguardandoAprovacao(req.aluno)) return res.redirect('/aluno/dashboard');
    const pedido = await rascunhosEstagioModel.buscarDoAluno(req.aluno.usuario_id);
    if (!req.aluno.arquivado && !(pedido && pedido.enviado_em)) return res.redirect('/aluno/estagio');
    const dados = pedido ? pedido.dados : {};
    const [orientador, concedente] = await Promise.all([
        dados.orientador_id ? usuariosModel.buscarPorId(dados.orientador_id) : null,
        dados.concedente_id ? concedentesModel.buscar(dados.concedente_id) : null,
    ]);
    res.render('aluno_aguardando', {
        arquivado: req.aluno.arquivado, enviadoEm: pedido ? pedido.enviado_em : null,
        orientador: orientador ? orientador.nome : dados.orientador_nome || '', concedente: concedente ? concedente.nome : dados.ficha?.nome || '',
    });
}

module.exports = { formulario, enviar, aguardando };
