// Arquivar, desarquivar e excluir estagiários, e o aviso manual das tarefas finais.
const { setFlash } = require('../../middleware/auth');
const alunosModel = require('../../models/alunos');
const usuariosModel = require('../../models/usuarios');
const { veTodosOsEstagios } = require('../../config/papeis');
const { enviarAvisoManual } = require('../../services/avisoConclusao');
const { idNaUrlValido } = require('../../utils/identificadores');

// Para onde voltar depois de arquivar, desarquivar ou excluir: a lista de onde
// a ação partiu (só destinos conhecidos).
const RETORNOS_ARQUIVO = {
    acompanhamento: '/professor/acompanhamento#estudantes',
    'acompanhamento-arquivados': '/professor/acompanhamento?arquivados=1#estudantes',
    painel: '/professor/dashboard',
    'painel-arquivados': '/professor/dashboard?arquivados=1',
};

function retornoArquivo(req, padrao) {
    return RETORNOS_ARQUIVO[req.body?.voltar] || RETORNOS_ARQUIVO[padrao];
}

// a lista de arquivados agora é a mesma tabela do dashboard, só com a flag
function listar(req, res) {
    res.redirect(veTodosOsEstagios(req.session.user)
        ? '/professor/acompanhamento?arquivados=1#estudantes'
        : '/professor/dashboard?arquivados=1');
}

// Arquivar em qualquer etapa é do setor de estágios (e do administrador);
// quem orienta arquiva só a lista de espera e o estágio encerrado.
async function arquivar(req, res) {
    const gestor = veTodosOsEstagios(req.session.user);
    const voltar = retornoArquivo(req, gestor ? 'acompanhamento' : 'painel');
    const arquivado = await alunosModel.arquivar(req.params.id, gestor);
    if (!arquivado) {
        setFlash(req, 'error', 'Esse estagiário não pode ser arquivado.');
        return res.redirect(voltar);
    }
    setFlash(req, 'success', 'Estagiário arquivado com sucesso.');
    res.redirect(voltar);
}

async function desarquivar(req, res) {
    await alunosModel.desarquivar(req.params.id);
    setFlash(req, 'success', 'Estagiário desarquivado com sucesso.');
    res.redirect(retornoArquivo(req, veTodosOsEstagios(req.session.user) ? 'acompanhamento-arquivados' : 'painel-arquivados'));
}

// Aviso das tarefas finais (relatório, FAC, FAPO, banca e FAA), enviado pelo
// botão do Acompanhamento: no máximo uma vez por dia para cada estudante,
// tanto pelo setor de estágios quanto pelo administrador.
async function avisarConclusao(req, res) {
    const voltar = RETORNOS_ARQUIVO.acompanhamento;
    const resultado = await enviarAvisoManual(req.params.id);
    if (resultado.ok) {
        setFlash(req, 'success', 'Aviso enviado por e-mail ao orientador, ao supervisor e ao estudante.');
    } else {
        setFlash(req, 'error', {
            hoje: 'O aviso deste estudante já foi enviado hoje. Tente novamente amanhã.',
            estado: 'O aviso só pode ser enviado para estágios com as horas cumpridas, ainda não encerrados nem arquivados.',
            falha: 'Não foi possível enviar o aviso por e-mail. Confira a configuração de e-mail e tente novamente.',
        }[resultado.motivo]);
    }
    res.redirect(voltar);
}

// Exclusão definitiva: setor de estágios e administrador, pelo Acompanhamento.
async function excluir(req, res) {
    const voltar = RETORNOS_ARQUIVO['acompanhamento-arquivados'];
    const aluno = idNaUrlValido(req.params.id) ? await alunosModel.buscarPorUsuarioId(req.params.id) : null;
    if (aluno && !aluno.arquivado) {
        setFlash(req, 'error', 'Arquive o estagiário antes de excluí-lo.');
        return res.redirect(voltar);
    }
    const resultado = aluno
        ? await usuariosModel.excluirSeSemVinculos(Number(req.params.id))
        : { excluido: false, motivo: 'nao_encontrado' };
    if (!resultado.excluido) {
        setFlash(req, 'error', resultado.motivo === 'vinculado'
            ? 'Este estagiário possui registros ou vínculos associados e não pode ser excluído, mesmo arquivado. Remova os vínculos antes de tentar novamente.'
            : 'Estagiário não encontrado.');
        return res.redirect(voltar);
    }

    setFlash(req, 'success', 'Estagiário excluído definitivamente.');
    res.redirect(voltar);
}

module.exports = { listar, arquivar, desarquivar, avisarConclusao, excluir };
