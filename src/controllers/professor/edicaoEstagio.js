// Edição de um estágio já aprovado.
const { setFlash } = require('../../middleware/auth');
const { avisarResponsaveis } = require('../../services/notificacoes');
const alunosModel = require('../../models/alunos');
const dadosEstagio = require('../../utils/dadosEstagio');
const professoresModel = require('../../models/professores');
const { validarHorarioTrabalho } = require('../../utils/horarioTrabalho');
const { ehCurso } = require('../../config/cursos');
const { validarResponsaveis } = require('../../utils/responsaveis');
const { veTodosOsEstagios } = require('../../config/papeis');
const { lerCargaHoraria, podeAlterarCurso } = require('../../utils/acessoAluno');
const { avisarConclusaoDasHoras, textoDoAviso } = require('../../services/avisoConclusao');
const { conferirFormulario } = require('../../utils/versaoEstagio');

async function atualizar(req, res) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.params.id);
    if (!aluno) {
        setFlash(req, 'error', 'Estagiário não encontrado.');
        return res.redirect('/professor/dashboard');
    }
    // erros e sucesso voltam para a aba de edição da tela do estudante
    const voltar = `/professor/aluno/${req.params.id}?aba=estagio`;
    req.aluno = aluno;
    if (!conferirFormulario(req, res, voltar)) return;
    if (aluno.arquivado) {
        setFlash(req, 'error', 'Não é possível editar um estágio arquivado. Desarquive primeiro.');
        return res.redirect(voltar);
    }
    if (aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado. Reabra a ata da banca para alterar os dados.');
        return res.redirect(voltar);
    }
    // o orientador do estagiário, o administrador e o setor de estágios editam o estágio
    const ehOrientadorDoAluno = Number(aluno.orientador_id) === Number(req.session.user.id);
    if (!ehOrientadorDoAluno && !veTodosOsEstagios(req.session.user)) {
        setFlash(req, 'error', 'Apenas o orientador do estagiário, um administrador ou o setor de estágios pode editar o estágio.');
        return res.redirect(voltar);
    }
    // a primeira definição do estágio é feita no fluxo de aprovação
    if (aluno.status === 'lista_espera') {
        setFlash(req, 'error', 'Este cadastro ainda aguarda aprovação. Defina o estágio pelo fluxo de aprovação.');
        return res.redirect(`/professor/cadastro-aluno/${aluno.usuario_id}`);
    }

    const { supervisor_id, orientador_id, carga_horaria } = req.body;

    // o curso vem junto no formulário: orientador, administrador e setor de estágios podem trocá-lo
    const cursoInformado = typeof req.body.curso === 'string' ? req.body.curso : '';
    const mudouCurso = Boolean(cursoInformado) && cursoInformado !== aluno.curso;
    if (mudouCurso && !podeAlterarCurso(req.session.user, aluno)) {
        setFlash(req, 'error', 'Apenas o orientador do estudante, um administrador ou o setor de estágios pode alterar o curso.');
        return res.redirect(voltar);
    }
    if (mudouCurso && !ehCurso(cursoInformado)) {
        setFlash(req, 'error', 'Selecione um dos cursos técnicos disponíveis.');
        return res.redirect(voltar);
    }

    // o quadro de horários é opcional: sem dia marcado, fica vazio
    const diasMarcados = [].concat(req.body.dias_trabalho || []).filter(Boolean);
    const quadroAnterior = aluno.horario_trabalho || {};
    const quadroComTurnos = Object.values(quadroAnterior).some(dia => dia.turnos);
    const mesmoQuadro = quadroComTurnos && diasMarcados.length === Object.keys(quadroAnterior).length
        && diasMarcados.every(dia => quadroAnterior[dia]?.inicio === req.body['horario_inicio_' + dia]
            && quadroAnterior[dia]?.fim === req.body['horario_fim_' + dia]);
    const { horarioTrabalho, erro: erroHorario } = mesmoQuadro ? { horarioTrabalho: quadroAnterior }
        : diasMarcados.length ? validarHorarioTrabalho(diasMarcados, req.body) : { horarioTrabalho: {} };
    if (erroHorario) {
        setFlash(req, 'error', erroHorario);
        return res.redirect(voltar);
    }

    // A edição não muda a situação: ela vem da aprovação, e "concluído" é
    // recalculado pelo modelo a partir das horas validadas e da carga horária.
    const status = 'em_andamento';

    // depois da aprovação o estágio sempre tem orientador
    if (!orientador_id) {
        setFlash(req, 'error', 'Selecione o professor orientador do estagiário.');
        return res.redirect(voltar);
    }

    const erroResponsaveis = await validarResponsaveis(supervisor_id, orientador_id);
    if (erroResponsaveis) {
        setFlash(req, 'error', erroResponsaveis);
        return res.redirect(voltar);
    }

    // concedente, ano do curso, atividades previstas, tipo e remuneração: na edição,
    // o que ficar em branco mantém o valor atual (estágios antigos não têm esses dados)
    const complemento = await dadosEstagio.validarDadosEstagio(dadosEstagio.lerCampos(req.body), {
        supervisorId: supervisor_id || null, exigir: false, atual: aluno,
    });
    if (complemento.erros.length) {
        setFlash(req, 'error', complemento.erros.map((e) => e.mensagem).join(' '));
        return res.redirect(voltar);
    }
    const empresa = complemento.valores.empresa;
    if (!empresa) {
        setFlash(req, 'error', 'Selecione a empresa ou pessoa concedente do estágio.');
        return res.redirect(voltar);
    }

    const cargaHoraria = lerCargaHoraria(carga_horaria);
    if (cargaHoraria === null) {
        setFlash(req, 'error', 'Informe a carga horária total em horas inteiras, de 1 a 9999.');
        return res.redirect(voltar);
    }

    try {
        await alunosModel.atualizarEstagio(req.params.id, {
            status, empresa, supervisorId: supervisor_id || null, orientadorId: orientador_id || null,
            cargaHoraria, horarioTrabalho, statusAnterior: aluno.status,
            versaoAnterior: aluno.versao_estagio, dados: complemento.valores,
        });
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
        return res.redirect(voltar);
    }
    if (mudouCurso) await alunosModel.atualizarCurso(req.params.id, cursoInformado);
    if (complemento.valores.supervisorCpf) {
        await professoresModel.definirCpf(supervisor_id, complemento.valores.supervisorCpf, { substituir: veTodosOsEstagios(req.session.user) });
    }

    await avisarResponsaveis(aluno.usuario_id, { supervisorId: supervisor_id, orientadorId: orientador_id }, aluno, req.session.user.id);

    // se a nova carga horária já foi cumprida, o estágio conclui agora
    const aviso = await avisarConclusaoDasHoras(aluno.usuario_id);
    setFlash(req, 'success', 'Estágio atualizado com sucesso.' + textoDoAviso(aviso));
    res.redirect(voltar);
}

module.exports = { atualizar };
