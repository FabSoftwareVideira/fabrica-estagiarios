// Agenda e agendamento das bancas.
const bancas = require('../../models/bancas');
const alunos = require('../../models/alunos');
const usuarios = require('../../models/usuarios');
const { setFlash } = require('../../middleware/auth');
const { avisar } = require('../../services/notificacoes');
const { dataIsoValida, formatarDataBr } = require('../../utils/datas');
const { agoraBrasilia, lerAgendamento, SITUACOES_BANCA } = require('../../utils/bancas');
const { notificarBanca, participantesDaBanca } = require('../../services/conviteBanca');
const { podeVerAluno } = require('../../utils/acessoAluno');
const { veTodosOsEstagios } = require('../../config/papeis');
const { enviarCsv } = require('../../utils/respostas');
const relatoriosModel = require('../../models/relatorios');
const { agruparAgenda, bancasSemAta } = require('../../utils/agendaBancas');

// Campos cuja mudança justifica avisar os participantes de novo.
const CAMPOS_DO_CONVITE = ['data', 'hora_inicio', 'hora_fim', 'sala', 'link_reuniao', 'observacoes', 'orientador_id', 'avaliador_1_id', 'avaliador_2_id', 'convidar_supervisor'];

const AVISO_SEM_EMAIL = ' Não foi possível enviar o aviso por e-mail; avise os participantes por outro meio.';

const AVISO_DESATIVADO = ' Os convites de banca por e-mail estão desativados pelo setor de estágios; avise os participantes por outro meio.';

// "Minhas bancas" é o padrão de quem orienta ou avalia; a gestão (setor de
// estágios e administração) começa vendo todas. ?ver= troca; ?minhas=1 continua valendo.
function filtrosDaAgenda(query, user) {
    const verTodasPorPadrao = veTodosOsEstagios(user);
    const ver = query.ver === 'todas' || query.ver === 'minhas' ? query.ver
        : (query.minhas === '1' ? 'minhas' : (verTodasPorPadrao ? 'todas' : 'minhas'));
    const filtros = { inicio: typeof query.inicio === 'string' ? query.inicio : agoraBrasilia().data,
        fim: typeof query.fim === 'string' ? query.fim : '', situacao: typeof query.situacao === 'string' ? query.situacao : '',
        minhas: ver === 'minhas' ? '1' : '' };
    if ((filtros.inicio && !dataIsoValida(filtros.inicio)) || (filtros.fim && !dataIsoValida(filtros.fim))
        || (filtros.inicio && filtros.fim && filtros.fim < filtros.inicio)
        || (filtros.situacao && !Object.hasOwn(SITUACOES_BANCA, filtros.situacao))) {
        throw Object.assign(new Error('Revise as datas e a situação usadas no filtro.'), { status: 400 });
    }
    return filtros;
}

async function listar(req, res) {
    let filtros;
    try { filtros = filtrosDaAgenda(req.query, req.session.user); } catch (e) { return res.status(e.status).send(e.message); }
    const user = req.session.user;
    const hoje = agoraBrasilia().data;
    const participanteId = filtros.minhas ? user.id : null;
    const [agenda, disponiveis, minhasAteHoje] = await Promise.all([
        bancas.listar({ ...filtros, participanteId }),
        bancas.listarAlunosDisponiveis(user),
        // bancas do orientador que já ocorreram e esperam a ata, fora do período filtrado
        bancas.listar({ fim: hoje, participanteId: user.id }),
    ]);
    const ver = filtros.minhas ? 'minhas' : 'todas';
    // os links das abas mantêm o período e a situação escolhidos
    const consultaAba = (v) => new URLSearchParams({ inicio: filtros.inicio, fim: filtros.fim, situacao: filtros.situacao, ver: v }).toString();
    res.render('professor_bancas', {
        grupos: agruparAgenda(agenda, hoje), total: agenda.length, semAta: bancasSemAta(minhasAteHoje, user.id, hoje),
        disponiveis, filtros, ver, consultaAba, situacoes: SITUACOES_BANCA, gestor: veTodosOsEstagios(user),
        queryCsv: consultaAba(ver),
    });
}

function nova(req, res) {
    if (!/^[1-9]\d*$/.test(req.query.aluno_id || '')) return res.redirect('/professor/bancas');
    res.redirect(`/professor/aluno/${req.query.aluno_id}/banca`);
}

async function exportar(req, res) {
    let filtros;
    try { filtros = filtrosDaAgenda(req.query, req.session.user); } catch (e) { return res.status(e.status).send(e.message); }
    const agenda = await bancas.listar({ ...filtros, participanteId: filtros.minhas ? req.session.user.id : null });
    const linhas = [['Estudante','Matrícula','Empresa','Orientador','Avaliador 1','Avaliador 2','Data','Início','Término','Fuso','Sala/local','Link','Situação','Observações'],
        ...agenda.map((b) => [b.aluno_nome,b.matricula,b.empresa,b.orientador_nome,b.avaliador_1_nome,b.avaliador_2_nome,
            formatarDataBr(b.data),b.hora_inicio,b.hora_fim,'America/Sao_Paulo',b.sala,b.link_reuniao,SITUACOES_BANCA[b.situacao],b.observacoes])];
    return enviarCsv(res, 'agenda-bancas.csv', linhas);
}

async function carregar(req, res, next) {
    if (!/^[1-9]\d*$/.test(req.params.id)) return res.status(404).send('Estudante não encontrado.');
    const aluno = await alunos.buscarPorUsuarioId(req.params.id);
    if (!aluno) return res.status(404).send('Estudante não encontrado.');
    // a agenda é compartilhada, mas o detalhe da banca é de quem participa dela,
    // dos responsáveis pelo estudante e da gestão
    if (!await podeVerAluno(req.session.user, aluno)) return res.status(403).send('Você não tem acesso à banca deste estudante.');
    req.aluno = aluno;
    next();
}

async function renderizar(req, res, valores, erros = []) {
    const [banca, professores, relatorio] = await Promise.all([bancas.buscarPorAluno(req.params.id), usuarios.listarProfessores(),
        relatoriosModel.buscar(req.aluno.usuario_id, req.aluno.versao_estagio)]);
    // só o orientador marca a banca; os demais consultam
    const gerencia = Number(req.aluno.orientador_id) === Number(req.session.user.id);
    // sem banca ativa, agendar exige o relatório de estágio aprovado pelo orientador
    const bancaAtiva = banca && ['agendada', 'remarcada'].includes(banca.situacao);
    const aguardaRelatorio = !bancaAtiva && banca?.situacao !== 'realizada' && relatorio?.situacao !== 'aprovado';
    const podeEditar = gerencia && req.aluno.status === 'concluido' && !req.aluno.encerrado_em && !req.aluno.arquivado
        && banca?.situacao !== 'realizada' && !aguardaRelatorio;
    res.render('professor_banca', { aluno: req.aluno, banca, professores, podeEditar, gerencia, relatorio, aguardaRelatorio,
        situacoes: SITUACOES_BANCA, erros, hoje: agoraBrasilia().data,
        valores: valores || banca || { data: '', hora_inicio: '', hora_fim: '', sala: '', link_reuniao: '',
            observacoes: '', avaliador_1_id: '', avaliador_2_id: '', convidar_supervisor: false, versao: 0 } });
}

function formulario(req, res) {
    return renderizar(req, res);
}

// Sino: estudante, avaliadores e o supervisor, se convidado. Quem marcou (o orientador) já sabe.
const integrantes = (aluno, banca) => [aluno.usuario_id, aluno.orientador_id, banca.avaliador_1_id, banca.avaliador_2_id,
    banca.convidar_supervisor ? aluno.supervisor_id : null].filter(Boolean).map(Number);

async function salvar(req, res) {
    if (Number(req.aluno.orientador_id) !== Number(req.session.user.id)) {
        return res.status(403).send('Apenas o orientador do estagiário pode gerenciar esta banca.');
    }
    const { valores, erros } = lerAgendamento(req.body);
    if (erros.length) return renderizar(req, res.status(422), valores, erros);
    try {
        const antes = await bancas.buscarPorAluno(req.aluno.usuario_id);
        const salva = await bancas.salvar(req.aluno.usuario_id, req.session.user, valores);
        const banca = await bancas.buscarPorAluno(req.aluno.usuario_id);
        let mensagem = salva.situacao === 'remarcada' ? 'Banca remarcada. O novo horário já está na agenda e na área do estudante.' : 'Agendamento salvo. A banca já aparece na agenda e na área do estudante.';

        // avisa por e-mail (com convite de calendário) quando a banca é nova,
        // volta de um cancelamento ou muda algo que interessa aos participantes
        const mudou = !antes || antes.situacao === 'cancelada'
            || CAMPOS_DO_CONVITE.some((campo) => String(antes[campo] ?? '') !== String(banca[campo] ?? ''));
        if (mudou) {
            const novos = !antes || antes.situacao === 'cancelada';
            const atuaisNoSino = integrantes(req.aluno, banca);
            await avisar('banca', req.aluno.usuario_id, atuaisNoSino, { detalhe: novos ? 'agendada' : 'remarcada', autor: req.session.user.id });
            if (!novos) {
                const sairam = integrantes(req.aluno, antes).filter((id) => !atuaisNoSino.includes(id));
                await avisar('banca', req.aluno.usuario_id, sairam, { detalhe: 'removido', autor: req.session.user.id });
            }
            const envio = await notificarBanca(banca, novos ? 'agendada' : 'remarcada');
            // quem saiu da banca recebe o cancelamento do evento antigo
            if (antes && !novos) {
                const atuais = new Set(participantesDaBanca(banca).map((p) => p.email));
                const removidos = participantesDaBanca(antes).filter((p) => !atuais.has(p.email));
                if (removidos.length) await notificarBanca(antes, 'removido', removidos);
            }
            mensagem += envio.desativado ? AVISO_DESATIVADO
                : envio.ok ? ' Os participantes foram avisados por e-mail, com convite para a agenda.' : AVISO_SEM_EMAIL;
        }
        setFlash(req, 'success', mensagem);
        res.redirect('/professor/bancas');
    } catch (e) {
        if (!e.status) throw e;
        return renderizar(req, res.status(e.status), valores, [e.message]);
    }
}

async function definirSituacao(req, res) {
    if (!/^\d+$/.test(String(req.body.versao ?? ''))) return res.status(400).send('Atualize a página antes de continuar.');
    try {
        await bancas.definirSituacao(req.aluno.usuario_id, req.session.user, Number(req.body.versao), req.body.situacao);
        let mensagem = req.body.situacao === 'cancelada' ? 'Banca cancelada. Sala e participantes liberados neste horário.' : 'Banca marcada como realizada. O encerramento do estágio continua sendo feito pela ata.';
        if (req.body.situacao === 'cancelada') {
            const banca = await bancas.buscarPorAluno(req.aluno.usuario_id);
            await avisar('banca', req.aluno.usuario_id, integrantes(req.aluno, banca), { detalhe: 'cancelada', autor: req.session.user.id });
            const envio = await notificarBanca(banca, 'cancelada');
            mensagem += envio.desativado ? AVISO_DESATIVADO : envio.ok ? ' Os participantes foram avisados por e-mail.' : AVISO_SEM_EMAIL;
        }
        setFlash(req, 'success', mensagem);
        res.redirect('/professor/bancas');
    } catch (e) {
        if (!e.status) throw e;
        return renderizar(req, res.status(e.status), null, [e.message]);
    }
}

module.exports = { listar, nova, exportar, carregar, formulario, salvar, definirSituacao };
