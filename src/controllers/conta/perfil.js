// Meu perfil: dados e preferências da própria pessoa.
const usuarios = require('../../models/usuarios');
const alunos = require('../../models/alunos');
const { podeCancelarProprioEstagio } = require('../../models/desligamentos');
const professores = require('../../models/professores');
const { setFlash } = require('../../middleware/auth');
const avatares = require('../../config/avatares');
const { CURSOS, ehCurso } = require('../../config/cursos');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../../utils/matricula');

async function mostrar(req, res) {
    const usuario = await usuarios.buscarPorId(req.session.user.id);
    req.session.user.avatarEmoji = usuario.avatar_emoji || null;
    const aluno = usuario.tipo === 'aluno' ? await alunos.buscarPorUsuarioId(usuario.id) : null;
    const professor = usuario.tipo === 'professor'
        ? await professores.buscarPorUsuarioId(usuario.id)
        : null;
    res.render('perfil', { usuario, aluno, professor, avatares, cursos: CURSOS, podeCancelarEstagio: podeCancelarProprioEstagio(aluno) });
}

async function atualizar(req, res) {
    const nome = String(req.body.nome ?? '').trim();
    const { valida: matriculaValida, valor: matricula } = lerMatricula(req.body.matricula);
    const curso = typeof req.body.curso === 'string' ? req.body.curso : '';
    const avatarEmoji = (typeof req.body.avatarEmoji === 'string' ? req.body.avatarEmoji.trim() : '') || null;

    if (!nome || nome.length > 150) {
        setFlash(req, 'error', 'Informe seu nome completo, com até 150 caracteres.');
        return res.redirect('/perfil');
    }

    if (avatarEmoji && !avatares.some((avatar) => avatar.emoji === avatarEmoji)) {
        setFlash(req, 'error', 'Escolha um avatar da lista ou fique sem avatar.');
        return res.redirect('/perfil');
    }
    if (req.session.user.tipo === 'aluno' && !matriculaValida) {
        setFlash(req, 'error', MENSAGEM_MATRICULA);
        return res.redirect('/perfil');
    }
    if (req.session.user.tipo === 'aluno' && !ehCurso(curso)) {
        setFlash(req, 'error', 'Selecione um dos cursos técnicos disponíveis.');
        return res.redirect('/perfil');
    }

    try {
        if (req.session.user.tipo === 'aluno') {
            const aluno = await alunos.buscarPorUsuarioId(req.session.user.id);
            if (aluno && matricula) {
                const matriculaExistente = await alunos.buscarPorMatricula(matricula);
                if (matriculaExistente && matriculaExistente.usuario_id !== req.session.user.id) {
                    setFlash(req, 'error', 'Essa matrícula já está cadastrada.');
                    return res.redirect('/perfil');
                }
            }
        }

        const usuario = await usuarios.atualizarPerfil(req.session.user.id, nome);
        req.session.user.nome = usuario.nome;

        await usuarios.atualizarAvatar(req.session.user.id, avatarEmoji);
        req.session.user.avatarEmoji = avatarEmoji;

        // caixa desmarcada não é enviada pelo navegador: ausente = não receber.
        // O lembrete de atividades só existe para estudantes; para os demais fica ligado.
        await usuarios.definirPreferenciasEmail(req.session.user.id, {
            bancas: req.body.receber_email_bancas === 'on',
            lembretes: req.session.user.tipo === 'aluno' ? req.body.receber_lembretes_atividades === 'on' : true,
        });

        if (req.session.user.tipo === 'aluno') {
            const aluno = await alunos.buscarPorUsuarioId(req.session.user.id);
            if (aluno) {
                await alunos.atualizarMatricula(req.session.user.id, matricula);
                await alunos.atualizarCurso(req.session.user.id, curso);
            }
        } else {
            await professores.definirRecebimentoRelatorio(
                req.session.user.id,
                req.body.receber_relatorio_semanal === 'on'
            );
        }

        setFlash(req, 'success', 'Perfil atualizado com sucesso.');
    } catch (err) {
        if (err.code === '23505') {
            setFlash(req, 'error', 'Essa matrícula já está cadastrada.');
        } else {
            console.error('[perfil] erro:', err.message);
            setFlash(req, 'error', 'Não foi possível atualizar o perfil.');
        }
    }
    res.redirect('/perfil');
}

module.exports = { mostrar, atualizar };
