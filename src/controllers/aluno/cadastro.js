// Cadastro inicial do estudante.
const { setFlash } = require('../../middleware/auth');
const alunosModel = require('../../models/alunos');
const usuariosModel = require('../../models/usuarios');
const avatares = require('../../config/avatares');
const { CURSOS, ehCurso } = require('../../config/cursos');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../../utils/matricula');

// completar-cadastro fica ANTES do requireAlunoCompleto de propósito:
// é justamente a rota que resolve a pendência dele.
async function formulario(req, res) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (aluno) return res.redirect('/aluno/dashboard'); // já completou, não deixa preencher de novo
    res.render('aluno_completar_cadastro', {
        nomeAtual: req.session.user.nome,
        avatares,
        selectedAvatar: req.session.user.avatarEmoji || '',
        cursos: CURSOS,
    });
}

async function concluir(req, res) {
    // matrícula obrigatória, só com números
    const { valida: matriculaValida, valor: matricula } = lerMatricula(req.body.matricula);
    if (!matriculaValida) {
        setFlash(req, 'error', MENSAGEM_MATRICULA);
        return res.redirect('/aluno/completar-cadastro');
    }
    const nome = String(req.body.nome ?? '').trim();
    const curso = typeof req.body.curso === 'string' ? req.body.curso : '';
    // avatar é opcional: sem escolha fica NULL e o cabeçalho mostra a inicial do nome
    const avatarEmoji = (typeof req.body.avatarEmoji === 'string' ? req.body.avatarEmoji.trim() : '') || null;
    if (!nome || nome.length > 150 || !ehCurso(curso) || (avatarEmoji && !avatares.some((avatar) => avatar.emoji === avatarEmoji))) {
        setFlash(req, 'error', 'Informe seu nome completo, a matrícula e escolha um curso. O avatar é opcional.');
        return res.redirect('/aluno/completar-cadastro');
    }
    try {
        // o GitHub nem sempre devolve o nome completo (às vezes só o primeiro
        // nome/login), então aproveitamos essa telinha pra confirmar/corrigir
        await usuariosModel.confirmarNome(req.session.user.id, nome);
        await usuariosModel.atualizarAvatar(req.session.user.id, avatarEmoji);
        req.session.user.nome = nome;
        req.session.user.avatarEmoji = avatarEmoji;

        await alunosModel.criar({ usuarioId: req.session.user.id, matricula, curso });
        // veio pelo "Iniciar meu estágio" da tela inicial: segue direto para o cadastro do estágio
        const irParaEstagio = req.session.depoisDoLogin === '/aluno/estagio';
        delete req.session.depoisDoLogin;
        setFlash(req, 'success', irParaEstagio
            ? 'Cadastro concluído! Agora preencha os dados do seu estágio e envie para o setor de estágios aprovar.'
            : 'Cadastro concluído! Agora cadastre o seu estágio e envie para o setor de estágios aprovar.');
        res.redirect(irParaEstagio ? '/aluno/estagio' : '/aluno/dashboard');
    } catch (err) {
        if (err.code === '23505') {
            setFlash(req, 'error', 'Essa matrícula já está cadastrada.');
        } else {
            console.error('[aluno/completar-cadastro] erro:', err.message);
            setFlash(req, 'error', 'Não foi possível concluir o cadastro. Tente novamente.');
        }
        res.redirect('/aluno/completar-cadastro');
    }
}

module.exports = { formulario, concluir };
