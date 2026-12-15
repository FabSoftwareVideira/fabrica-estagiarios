// Primeiro cadastro do estudante (/cadastro). Quem entra com o Google e não tem
// cadastro fica só aqui, sem conta (req.session.novoEstudante): preenche os
// próprios dados e os do estágio. Ao enviar, a conta é criada e o cadastro
// espera a aprovação do orientador, do setor de estágios ou do administrador.
const { setFlash, iniciarSessao } = require('../../middleware/auth');
const usuariosModel = require('../../models/usuarios');
const alunosModel = require('../../models/alunos');
const cadastros = require('../../models/cadastrosEstudantes');
const inclusao = require('../../utils/inclusaoEstagio');
const { lerMatricula } = require('../../utils/matricula');
const { avisarOrientador } = require('../../services/avisoSolicitacao');
const { avisar } = require('../../services/notificacoes');

// Só para quem veio do login com Google sem cadastro. Se nesse meio-tempo o
// setor cadastrou o e-mail, a pessoa entra de novo e cai na conta certa.
async function exigirNovoEstudante(req, res, next) {
    const novo = req.session.novoEstudante;
    if (req.session.user || !novo) return res.redirect('/login');
    const conta = (novo.googleId && await usuariosModel.buscarPorGoogleId(novo.googleId)) || await usuariosModel.buscarPorEmail(novo.email);
    if (conta && (!conta.ativo || conta.tipo !== 'aluno' || conta.id !== novo.usuarioId || await alunosModel.buscarPorUsuarioId(conta.id))) {
        delete req.session.novoEstudante;
        setFlash(req, 'error', 'Este e-mail já tem cadastro. Entre com o Google de novo para acessá-lo.');
        return res.redirect('/');
    }
    next();
}

async function mostrar(req, res, { dados, erros = [], status = 200 } = {}) {
    const novo = req.session.novoEstudante;
    const iniciais = dados || await cadastros.buscarRascunho(novo.email) || { nome: novo.nome };
    res.status(status).render('professor_estagio_form', await inclusao.montarTela({
        dados: { ...iniciais, email: novo.email }, erros, estudante: { novo: true, email: novo.email },
    }));
}

const formulario = (req, res) => mostrar(req, res);

async function enviar(req, res) {
    const novo = req.session.novoEstudante;
    // o e-mail é sempre o confirmado pelo Google
    const dados = { ...inclusao.lerDados(req.body), modo: 'novo', aluno_id: '', email: novo.email };
    if (req.body.acao === 'rascunho') {
        await cadastros.salvarRascunho(novo.email, dados);
        setFlash(req, 'success', 'Rascunho salvo. Para continuar depois, entre com esta mesma conta Google. O cadastro só é enviado quando você concluir.');
        return res.redirect('/cadastro');
    }

    const { erros } = await inclusao.validar(dados, { doEstudante: true, exigirFicha: true });
    if (erros.length) return mostrar(req, res, { dados, erros, status: 422 });

    let usuario;
    try {
        usuario = await cadastros.concluir({ ...novo, nome: dados.nome, matricula: lerMatricula(dados.matricula).valor, curso: dados.curso, dados });
    } catch (err) {
        console.error('[cadastro] erro ao concluir:', err.message);
        return mostrar(req, res, {
            dados, status: 422, erros: [err.code === '23505' ? 'O e-mail ou a matrícula já está em uso. Procure o setor de estágios.' : 'Não foi possível concluir o cadastro. Tente novamente.'],
        });
    }
    await iniciarSessao(req, { id: usuario.id, nome: usuario.nome, email: usuario.email, tipo: 'aluno', cargo: null, supervisorAprovado: true, avatarEmoji: usuario.avatar_emoji || null });
    await avisar('estagio_solicitado', usuario.id, dados.orientador_id, { setor: true });
    await avisarOrientador(usuario.id);
    setFlash(req, 'success', 'Cadastro enviado! Agora é só aguardar a aprovação.');
    res.redirect('/aluno/aguardando');
}

module.exports = { exigirNovoEstudante, formulario, enviar };
