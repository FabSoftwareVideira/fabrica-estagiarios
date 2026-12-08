// Avisos do sino. Nunca lançam erro: a ação que gerou o aviso já foi salva.
const modelo = require('../models/notificacoes');
const alunosModel = require('../models/alunos');
const { DO_ESTUDANTE, DA_EQUIPE } = require('../config/notificacoes');

async function semFalhar(acao) {
    try {
        return await acao();
    } catch (erro) {
        console.error('[notificacoes]', erro.message);
        return null;
    }
}

// para: ids de quem recebe (vazios e repetidos são ignorados); setor: inclui o setor
// de estágios; autor: quem fez a ação, que não precisa ser avisado dela.
function avisar(tipo, alunoId, para, { detalhe = null, setor = false, autor = null } = {}) {
    return semFalhar(async () => {
        const ids = new Set([].concat(para, setor ? await modelo.idsDoSetor() : []).filter(Boolean).map(Number));
        ids.delete(Number(autor));
        if (ids.size) await modelo.criar(tipo, alunoId, [...ids], detalhe);
    });
}

const resolver = (tipo, alunoId) => semFalhar(() => modelo.resolver(tipo, alunoId));

// Novo supervisor ou orientador (na aprovação, na inclusão ou numa troca).
async function avisarResponsaveis(alunoId, { supervisorId, orientadorId }, antes, autor) {
    const mudou = (novo, anterior) => (Number(novo) !== Number(anterior) ? novo : null);
    await avisar('novo_supervisionado', alunoId, mudou(supervisorId, antes.supervisor_id), { autor });
    await avisar('novo_orientado', alunoId, mudou(orientadorId, antes.orientador_id), { autor });
}

// Horas cumpridas: uma vez por estágio, mesmo com o e-mail desse aviso desligado.
function avisarHorasConcluidas(alunoId) {
    return semFalhar(async () => {
        const aluno = await alunosModel.buscarPorUsuarioId(alunoId);
        if (!aluno || aluno.status !== 'concluido' || aluno.encerrado_em || aluno.arquivado) return;
        const detalhe = `v${aluno.versao_estagio}`;
        if (await modelo.existe('horas_concluidas', aluno.usuario_id, detalhe)) return;
        await avisar('horas_concluidas', aluno.usuario_id, [aluno.usuario_id, aluno.orientador_id], { detalhe });
        if (!await modelo.temFac(aluno.usuario_id)) await avisar('preencher_fac', aluno.usuario_id, aluno.supervisor_id);
    });
}

const formatoQuando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function apresentar(n, user) {
    const tipo = (user.tipo === 'aluno' ? DO_ESTUDANTE : DA_EQUIPE)[n.tipo];
    if (!tipo) return null;
    // o supervisor externo só abre as telas de quem ainda supervisiona, e nunca a da banca
    let link = tipo.link(n);
    if (user.cargo === 'supervisor') {
        if (Number(n.supervisor_id) !== Number(user.id)) link = '/professor/dashboard';
        else if (n.tipo === 'banca') link = `/professor/aluno/${n.aluno_id}`;
    }
    return { id: n.id, icone: tipo.icone, texto: tipo.texto(n), link, lida: Boolean(n.lida_em), quando: formatoQuando.format(new Date(n.criada_em)).replace(', ', ' às ') };
}

async function listar(user, limite) {
    return (await modelo.listar(user.id, limite)).map((n) => apresentar(n, user)).filter(Boolean);
}

// Para o sino do cabeçalho.
async function resumo(user) {
    return await semFalhar(async () => ({ naoLidas: await modelo.contarNaoLidas(user.id), recentes: await listar(user, 5) })) || { naoLidas: 0, recentes: [] };
}

module.exports = { avisar, resolver, avisarResponsaveis, avisarHorasConcluidas, apresentar, listar, resumo };
