// Cadastro do estágio pelo próprio estudante.
// Mesma tela da inclusão feita pelo setor de estágios. O estudante continua na
// lista de espera: a solicitação vai para o setor, que revisa e aprova. Ele não
// cadastra concedente; escolhe uma das cadastradas pelo setor.
const { setFlash } = require('../../middleware/auth');
const rascunhosEstagioModel = require('../../models/estagiosRascunhos');
const inclusaoEstagio = require('../../utils/inclusaoEstagio');

async function telaDoEstudante(req, res, { dados, erros = [], status = 200 } = {}) {
    const pedido = await rascunhosEstagioModel.buscarDoAluno(req.aluno.usuario_id);
    const locais = await inclusaoEstagio.montarTela({
        dados: dados || (pedido ? pedido.dados : {}),
        erros,
        estudante: { ...req.aluno, solicitacaoEnviadaEm: pedido ? pedido.enviado_em : null },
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

    if (req.body.acao === 'rascunho' && !(pedido && pedido.enviado_em)) {
        await rascunhosEstagioModel.salvarDoAluno(req.aluno.usuario_id, dados, false);
        setFlash(req, 'success', 'Rascunho salvo. Continue quando quiser e envie para o setor de estágios.');
        return res.redirect('/aluno/dashboard');
    }

    const { erros } = await inclusaoEstagio.validar(dados, { doEstudante: true });
    if (erros.length) return telaDoEstudante(req, res, { dados, erros, status: 422 });

    await rascunhosEstagioModel.salvarDoAluno(req.aluno.usuario_id, dados, true);
    setFlash(req, 'success', pedido && pedido.enviado_em
        ? 'Alterações enviadas ao setor de estágios.'
        : 'Solicitação enviada! O setor de estágios vai revisar e aprovar o seu estágio. Enquanto isso, você continua na lista de espera.');
    return res.redirect('/aluno/dashboard');
}

module.exports = { formulario, enviar };
