// Guardas da área do estudante (/aluno).
const { setFlash } = require('./auth');
const alunosModel = require('../models/alunos');
const atividadesModel = require('../models/atividades');
const relatoriosModel = require('../models/relatorios');

async function requireEstagioConcluido(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);

    if (!aluno || aluno.status !== 'concluido') {
        setFlash(req, 'error', 'A FAA só pode ser gerada após a conclusão do estágio.');
        return res.redirect('/aluno/dashboard');
    }

    req.aluno = aluno;
    next();
}

// ── Cadastro do estágio pelo próprio estudante ───────────────────────────
// Mesma tela da inclusão feita pelo setor de estágios. O estudante continua na
// lista de espera: a solicitação vai para o setor, que revisa e aprova. Ele não
// cadastra concedente; escolhe uma das cadastradas pelo setor.
function requireListaDeEspera(req, res, next) {
    if (req.aluno.status === 'lista_espera' && !req.aluno.arquivado) return next();
    setFlash(req, 'error', 'Seu estágio já foi definido. Para mudar algum dado, fale com seu orientador ou com o setor de estágios.');
    return res.redirect('/aluno/dashboard');
}

// ── Relatório descritivo de estágio ─────────────────────────────────────
// Depois de cumprir as horas, o estudante envia o relatório ao orientador:
// o PDF do modelo do curso ou, nos cursos que permitem, escrito no sistema.
async function requireRelatorio(req, res, next) {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (!aluno || aluno.status !== 'concluido') {
        setFlash(req, 'error', 'O relatório de estágio fica disponível depois que as suas horas forem validadas.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
    req.aluno = aluno;
    req.relatorio = await relatoriosModel.buscar(aluno.usuario_id, aluno.versao_estagio);
    next();
}

async function carregarAtividadeDoEstudante(req, res, next) {
    const atividadeId = Number(req.params.id);
    if (!Number.isSafeInteger(atividadeId) || atividadeId < 1) {
        setFlash(req, 'error', 'Atividade inválida.');
        return res.redirect('/aluno/dashboard?aba=atividades');
    }
    const atividade = await atividadesModel.buscarPorIdDoAluno(atividadeId, req.session.user.id);
    if (!atividade) {
        setFlash(req, 'error', 'Atividade não encontrada.');
        return res.redirect('/aluno/dashboard?aba=atividades');
    }
    req.atividade = atividade;
    next();
}

module.exports = { requireEstagioConcluido, requireListaDeEspera, requireRelatorio, carregarAtividadeDoEstudante };
