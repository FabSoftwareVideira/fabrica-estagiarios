const router = require('express').Router();
const { requireRole, requireEmAndamento, requireAlunoCompleto, setFlash } = require('../middleware/auth');
const alunosModel = require('../models/alunos');
const atividadesModel = require('../models/atividades');
const desligamentosModel = require('../models/desligamentos');
const usuariosModel = require('../models/usuarios');
const faasModel = require('../models/faas');
const faposModel = require('../models/fapos');
const facsModel = require('../models/facs');
const fichasRascunhosModel = require('../models/fichasRascunhos');
const bancasModel = require('../models/bancas');
const { SITUACOES_BANCA } = require('../utils/bancas');
const { gerarFacPdf } = require('../services/facPdf');
const { gerarFaaPdf, formatarDataBr } = require('../services/faaPdf');
const { gerarFichaAcompanhamentoPdf } = require('../services/fichaAcompanhamentoPdf');
const { gerarFapoPdf } = require('../services/fapoPdf');
const avatares = require('../config/avatares');
const faresModel = require('../models/fares');
const { gerarFarePdf } = require('../services/farePdf');
const { montarContexto, dadosParaPdf } = require('../services/ataDados');
const { formatarHora, dataLocalIso, dataIsoValida, dataParaInput, nomeParaArquivo } = require('../utils/datas');
const { DIAS_TRABALHO } = require('../utils/horarioTrabalho');
const { CURSOS, ehCurso } = require('../config/cursos');
const { lerMatricula, MENSAGEM_MATRICULA } = require('../utils/matricula');
const { conferirFormulario } = require('../utils/versaoEstagio');
const express = require('express');
const relatoriosModel = require('../models/relatorios');
const { pdfDoRelatorio } = require('../services/relatorioPdf');
const { avisarRelatorio } = require('../services/avisoRelatorio');
const { podeEscrever, SECOES_EMPRESA, SECOES_FINAIS, SITUACOES_RELATORIO, LIMITES, ETAPAS_RELATORIO, CHAVES_ETAPAS } = require('../config/relatorio');
const { contextoDoEstagio, completarComSugestoes } = require('../services/relatorioSugestoes');
const rascunhosEstagioModel = require('../models/estagiosRascunhos');
const inclusaoEstagio = require('../utils/inclusaoEstagio');

router.use(requireRole('aluno'));

// completar-cadastro fica ANTES do requireAlunoCompleto de propósito:
// é justamente a rota que resolve a pendência dele.
router.get('/completar-cadastro', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (aluno) return res.redirect('/aluno/dashboard'); // já completou, não deixa preencher de novo
    res.render('aluno_completar_cadastro', {
        nomeAtual: req.session.user.nome,
        avatares,
        selectedAvatar: req.session.user.avatarEmoji || '',
        cursos: CURSOS,
    });
});

router.post('/completar-cadastro', async (req, res) => {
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
});

router.use(requireAlunoCompleto);

function enviarPdf(res, prefixo, alunoNome, pdfBytes) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${prefixo}-${nomeParaArquivo(alunoNome)}.pdf"`);
    return res.send(Buffer.from(pdfBytes));
}

// atividades do aluno no formato usado pelo calendário (uma entrada por atividade)
function dadosCalendario(atividades) {
    return atividades.map((a) => ({
        data: dataParaInput(a.data),
        horas: Number(a.horas),
        status: a.status_validacao,
        inicio: formatarHora(a.hora_inicio),
        fim: formatarHora(a.hora_fim),
        descricao: a.descricao,
    }));
}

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

async function telaDoEstudante(req, res, { dados, erros = [], status = 200 } = {}) {
    const pedido = await rascunhosEstagioModel.buscarDoAluno(req.aluno.usuario_id);
    const locais = await inclusaoEstagio.montarTela({
        dados: dados || (pedido ? pedido.dados : {}),
        erros,
        estudante: { ...req.aluno, solicitacaoEnviadaEm: pedido ? pedido.enviado_em : null },
    });
    res.status(status).render('professor_estagio_form', locais);
}

router.get('/estagio', requireListaDeEspera, (req, res) => telaDoEstudante(req, res));

router.post('/estagio', requireListaDeEspera, async (req, res) => {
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
});

router.get('/dashboard', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    const fapoSalva = await faposModel.buscarPorAluno(req.session.user.id);
    const faaSalva = await faasModel.buscarPorAluno(req.session.user.id);
    const faaRascunho = await fichasRascunhosModel.buscar(req.session.user.id, 'FAA');

    const horasRealizadas = Number(aluno.horas_realizadas);
    const horasPendentes = Number(aluno.horas_pendentes);
    const cargaHoraria = aluno.carga_horaria;
    const percentual = cargaHoraria > 0 ? Math.min(100, Math.round((horasRealizadas / cargaHoraria) * 100)) : 0;

    res.render('aluno_dashboard', {
        aluno,
        // na lista de espera, o estudante cadastra o próprio estágio para o setor aprovar
        solicitacaoEstagio: aluno.status === 'lista_espera' ? await rascunhosEstagioModel.buscarDoAluno(aluno.usuario_id) : null,
        atividades,
        abaInicial: ['atividades', 'fichas'].includes(req.query.aba) ? req.query.aba : 'resumo',
        fapoSalva,
        facSalva: await facsModel.buscarPorAluno(req.session.user.id),
        banca: await bancasModel.buscarPorAluno(req.session.user.id),
        situacoesBanca: SITUACOES_BANCA,
        faaSalva,
        faaRascunho,
        horasRealizadas,
        horasPendentes,
        cargaHoraria,
        horasRestantes: Math.max(0, cargaHoraria - horasRealizadas),
        percentual,
        encerrado: Boolean(aluno.encerrado_em),
        fareSalva: aluno.encerrado_em ? await faresModel.buscarPorAluno(req.session.user.id) : null,
        calendario: dadosCalendario(atividades),
        horariosTrabalho: aluno.horario_trabalho || {},
        diasTrabalho: DIAS_TRABALHO,
        desligamentos: await desligamentosModel.listar(req.session.user.id),
        relatorio: await relatoriosModel.buscar(aluno.usuario_id, aluno.versao_estagio),
        situacoesRelatorio: SITUACOES_RELATORIO,
        hoje: dataLocalIso(),
    });
});

router.post('/desligamentos/:id/aproveitar', async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return res.status(404).send('Desligamento não encontrado.');
    try {
        await desligamentosModel.solicitar(req.params.id, req.session.user.id);
        setFlash(req, 'success', 'Solicitação registrada. Imprima a ficha, obtenha a assinatura do supervisor em todas as páginas e entregue à gestão ou ao orientador.');
    } catch (e) {
        if (!e.status) throw e;
        setFlash(req, 'error', e.message);
    }
    res.redirect('/aluno/dashboard?aba=fichas');
});

router.get('/desligamentos/:id/ficha-acompanhamento', async (req, res) => {
    if (!/^[1-9]\d{0,9}$/.test(req.params.id) || Number(req.params.id) > 2147483647) return res.status(404).send('Desligamento não encontrado.');
    const desligamento = await desligamentosModel.buscar(req.params.id, req.session.user.id);
    if (!desligamento) return res.status(404).send('Desligamento não encontrado.');
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    const atividades = await desligamentosModel.atividades(desligamento.id, req.session.user.id);
    try {
        const bytes = await gerarFichaAcompanhamentoPdf({
            aluno: { ...aluno, empresa: desligamento.empresa, supervisor_nome: desligamento.supervisor_nome },
            atividades,
        });
        res.setHeader('Cache-Control', 'no-store, private');
        return enviarPdf(res, 'Ficha-Acompanhamento', aluno.nome, bytes);
    } catch (e) {
        console.error('[aluno/desligamento/ficha-acompanhamento] erro:', e.message);
        setFlash(req, 'error', 'Não foi possível gerar a ficha de acompanhamento. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
});

router.get('/faa', requireEstagioConcluido, async (req, res) => {
    const faaSalva = await faasModel.buscarPorAluno(req.session.user.id);
    const rascunhoSalvo = await fichasRascunhosModel.buscar(req.session.user.id, 'FAA');
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    const validadas = atividades
        .filter((a) => a.status_validacao === 'validada')
        .sort((a, b) => new Date(a.data) - new Date(b.data));

    const datas = validadas
        .map((a) => new Date(a.data))
        .filter((data) => !Number.isNaN(data.getTime()));

    const periodoSugerido = datas.length > 0
        ? `${formatarDataBr(datas[0])} a ${formatarDataBr(datas[datas.length - 1])}`
        : '';

    res.render('aluno_faa', {
        aluno: req.aluno,
        faaSalva,
        rascunhoSalvo,
        periodo: rascunhoSalvo?.dados.periodo ?? faaSalva?.periodo ?? periodoSugerido,
        atividadesTexto: rascunhoSalvo?.dados.atividades ?? faaSalva?.atividades ?? '',
        comentarios: rascunhoSalvo?.dados.comentarios ?? faaSalva?.comentarios ?? '',
        dataAssinatura: rascunhoSalvo?.dados.data_assinatura ?? (faaSalva ? dataParaInput(faaSalva.data_assinatura) : dataLocalIso()),
        notasSalvas: rascunhoSalvo?.dados.notas ?? faaSalva?.notas ?? [],
        respostasSalvas: rascunhoSalvo?.dados.respostas ?? faaSalva?.respostas ?? [],
        somenteLeitura: Boolean(req.aluno.encerrado_em),
    });
});

router.post('/faa', requireEstagioConcluido, async (req, res) => {
    if (!conferirFormulario(req, res, '/aluno/faa')) return;
    if (req.aluno.encerrado_em) {
        setFlash(req, 'error', 'O estágio foi encerrado e a FAA não pode mais ser alterada. Você pode apenas imprimir as fichas.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }

    const acao = ['salvar', 'rascunho'].includes(req.body.acao) ? req.body.acao : 'salvar_pdf';
    // a empresa é a cadastrada no estágio pelo professor, nunca digitada pelo aluno
    const empresa = (req.aluno.empresa || '').trim();

    if (!empresa) {
        setFlash(req, 'error', 'A empresa/concedente não foi cadastrada pelo professor do estágio.');
        return res.redirect('/aluno/faa');
    }

    if (acao === 'rascunho') {
        const campo = (valor, limite = 5000) => typeof valor === 'string' ? valor.slice(0, limite) : '';
        const dados = {
            periodo: campo(req.body.periodo, 80),
            atividades: campo(req.body.atividades),
            comentarios: campo(req.body.comentarios, 1500),
            data_assinatura: campo(req.body.data_assinatura, 10),
            notas: Array.from({ length: 10 }, (_, i) => campo(req.body[`nota_${i + 1}`], 10)),
            respostas: Array.from({ length: 7 }, (_, i) => campo(req.body[`q_${i + 1}`], 20)),
        };
        try {
            await fichasRascunhosModel.salvar(req.session.user.id, 'FAA', dados, { versao: req.aluno.versao_estagio });
            setFlash(req, 'success', 'Rascunho da FAA salvo. Você poderá continuar o preenchimento mais tarde.');
        } catch (err) {
            console.error('[aluno/faa] erro ao salvar rascunho:', err.message);
            setFlash(req, 'error', 'Não foi possível salvar o rascunho da FAA. Tente novamente.');
        }
        return res.redirect('/aluno/faa');
    }

    const periodo = (req.body.periodo || '').trim();
    const atividades = (req.body.atividades || '').trim();
    const comentarios = (req.body.comentarios || '').trim();
    const notasBrutas = Array.from({ length: 10 }, (_, i) => req.body[`nota_${i + 1}`]);
    const notas = notasBrutas.map((nota) => Number(nota));
    const respostas = Array.from({ length: 7 }, (_, i) => req.body[`q_${i + 1}`]);
    const respostasValidas = ['sim', 'nao', 'mais_menos'];

    const dataAssinatura = req.body.data_assinatura || '';

    const dadosInvalidos = !periodo
        || !atividades
        || !dataIsoValida(dataAssinatura)
        || notasBrutas.some((nota) => String(nota ?? '').trim() === '')
        || notas.some((nota) => !Number.isFinite(nota) || nota < 0 || nota > 10)
        || respostas.some((resposta) => !respostasValidas.includes(resposta));

    if (dadosInvalidos) {
        setFlash(req, 'error', 'Preencha todos os campos obrigatórios com notas entre 0 e 10.');
        return res.redirect('/aluno/faa');
    }

    try {
        await faasModel.salvar({
            alunoId: req.session.user.id,
            empresa,
            periodo,
            notas,
            atividades,
            respostas,
            comentarios,
            dataAssinatura,
            contexto: { versao: req.aluno.versao_estagio },
        });
    } catch (err) {
        console.error('[aluno/faa] erro ao salvar ficha:', err.message);
        setFlash(req, 'error', 'Não foi possível salvar a ficha da FAA. Tente novamente.');
        return res.redirect('/aluno/faa');
    }

    if (acao === 'salvar') {
        setFlash(req, 'success', 'Ficha salva. Você pode alterá-la e gerar o PDF quando quiser.');
        return res.redirect('/aluno/faa');
    }

    try {
        const pdfBytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa,
            periodo,
            notas,
            atividades,
            respostas,
            comentarios,
            dataAssinatura,
        });

        return enviarPdf(res, 'FAA', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/faa] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'A ficha foi salva, mas não foi possível gerar o PDF. Tente novamente.');
        return res.redirect('/aluno/faa');
    }
});

router.get('/faa/pdf', requireEstagioConcluido, async (req, res) => {
    const faa = await faasModel.buscarPorAluno(req.session.user.id);

    if (!faa) {
        setFlash(req, 'error', 'Salve a ficha da FAA antes de gerar o PDF.');
        return res.redirect('/aluno/faa');
    }

    try {
        const pdfBytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || faa.empresa,
            periodo: faa.periodo,
            notas: faa.notas,
            atividades: faa.atividades,
            respostas: faa.respostas,
            comentarios: faa.comentarios,
            dataAssinatura: dataParaInput(faa.data_assinatura),
        });

        return enviarPdf(res, 'FAA', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/faa/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAA. Tente novamente.');
        return res.redirect('/aluno/faa');
    }
});

router.get('/fac/pdf', async (req, res) => {
    const fac = await facsModel.buscarPorAluno(req.session.user.id);
    if (!fac) {
        setFlash(req, 'error', 'O supervisor ainda não preencheu a avaliação.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
    const bytes = await gerarFacPdf({ aluno: req.aluno, fac });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="FAC-${nomeParaArquivo(req.aluno.nome)}.pdf"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(Buffer.from(bytes));
});

router.get('/fapo/pdf', requireEstagioConcluido, async (req, res) => {
    const fapo = await faposModel.buscarPorAluno(req.session.user.id);

    if (!fapo) {
        setFlash(req, 'error', 'A FAPO ainda não foi avaliada pelo seu orientador.');
        return res.redirect('/aluno/dashboard');
    }

    try {
        const pdfBytes = await gerarFapoPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || '',
            nota: Number(fapo.nota),
            comentarios: fapo.comentarios,
            dataAssinatura: dataParaInput(fapo.data_assinatura),
        });

        return enviarPdf(res, 'FAPO', req.aluno.nome, pdfBytes);
    } catch (err) {
        console.error('[aluno/fapo/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAPO. Tente novamente.');
        return res.redirect('/aluno/dashboard');
    }
});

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
const relatorioEditavel = (aluno, relatorio) => !aluno.encerrado_em && !aluno.arquivado
    && (!relatorio || ['rascunho', 'devolvido'].includes(relatorio.situacao));
const textoDoAvisoRelatorio = (aviso) => (aviso.desativado ? '' : aviso.ok
    ? ' O orientador foi avisado por e-mail.'
    : ' Não foi possível avisar o orientador por e-mail; avise-o por outro meio.');

// Etapa a mostrar: a pedida (?etapa=) ou, sem pedido, a primeira com pendência.
function etapaDoRelatorio(req, escrever, pendencias) {
    const { relatorio } = req;
    if (!relatorioEditavel(req.aluno, relatorio)) return 'resumo';
    if (!escrever) return 'pdf';
    const pedida = req.query.etapa || { pdf: 'pdf', escrever: 'estagio' }[req.query.modo];
    if (pedida === 'pdf' || pedida === 'inicio' || CHAVES_ETAPAS.includes(pedida)) return pedida;
    if (!relatorio) return 'inicio';
    if (relatorio.formato === 'pdf') return 'pdf';
    return CHAVES_ETAPAS.find((chave) => pendencias[chave] && pendencias[chave].length) || 'revisao';
}

router.get('/relatorio', requireRelatorio, async (req, res) => {
    const escrever = podeEscrever(req.aluno.curso);
    const salvos = req.relatorio && req.relatorio.formato === 'escrito' ? req.relatorio.dados : null;
    const pendencias = relatoriosModel.pendenciasPorEtapa(salvos || {});
    const etapa = etapaDoRelatorio(req, escrever, pendencias);
    const formulario = req.session.relatorioForm || null;
    delete req.session.relatorioForm;
    const contexto = await contextoDoEstagio(req.aluno);
    // nas etapas do formulário, o que ainda está vazio vem sugerido pelo sistema
    const { dados, sugeridas } = CHAVES_ETAPAS.includes(etapa) && etapa !== 'revisao'
        ? completarComSugestoes(formulario || salvos, contexto)
        : { dados: salvos || { empresa: {}, atividades: [], finais: {} }, sugeridas: [] };
    res.render('aluno_relatorio', {
        aluno: req.aluno, relatorio: req.relatorio, podeEscrever: escrever, etapa,
        editavel: relatorioEditavel(req.aluno, req.relatorio),
        dados, sugeridas, salvos, pendencias, contexto,
        SECOES_EMPRESA, SECOES_FINAIS, SITUACOES_RELATORIO, LIMITES, ETAPAS_RELATORIO,
    });
});

// Relatório escrito no sistema. Com `etapa`, grava só a parte daquela tela e
// segue para a próxima (avancar), a anterior (voltar), a escolhida (ir) ou
// fica (rascunho); `acao=enviar` manda ao orientador. Sem `etapa`, o corpo
// traz o relatório inteiro.
router.post('/relatorio', requireRelatorio, async (req, res) => {
    if (!podeEscrever(req.aluno.curso)) {
        setFlash(req, 'error', 'O relatório do seu curso é enviado em PDF, no modelo do curso.');
        return res.redirect('/aluno/relatorio');
    }
    if (!relatorioEditavel(req.aluno, req.relatorio)) {
        setFlash(req, 'error', 'O relatório já foi enviado ao orientador e não pode ser alterado agora.');
        return res.redirect('/aluno/relatorio');
    }
    const etapa = CHAVES_ETAPAS.includes(req.body.etapa) ? req.body.etapa : null;
    const atuais = req.relatorio && req.relatorio.formato === 'escrito' ? req.relatorio.dados : null;
    const dados = etapa ? relatoriosModel.mesclarEtapa(atuais, etapa, req.body) : relatoriosModel.lerDados(req.body);
    const salvo = await relatoriosModel.salvarEscrito(req.aluno.usuario_id, req.aluno.versao_estagio, dados);
    if (!salvo) {
        setFlash(req, 'error', 'O relatório não pode ser alterado agora.');
        return res.redirect('/aluno/relatorio');
    }
    const acao = req.body.acao;
    if (acao !== 'enviar') {
        const indice = Math.max(0, CHAVES_ETAPAS.indexOf(etapa || 'estagio'));
        let destino = CHAVES_ETAPAS.includes(req.body.ir) ? req.body.ir : CHAVES_ETAPAS[indice];
        if (!CHAVES_ETAPAS.includes(req.body.ir) && acao === 'avancar') destino = CHAVES_ETAPAS[Math.min(indice + 1, CHAVES_ETAPAS.length - 1)];
        if (!CHAVES_ETAPAS.includes(req.body.ir) && acao === 'voltar') destino = CHAVES_ETAPAS[Math.max(indice - 1, 0)];
        if (acao === 'rascunho' || (!etapa && !req.body.ir)) setFlash(req, 'success', 'Rascunho do relatório salvo. Você pode continuar depois.');
        return res.redirect(`/aluno/relatorio?etapa=${destino}`);
    }
    const faltando = relatoriosModel.pendenciasParaEnvio(dados);
    if (faltando.length) {
        setFlash(req, 'error', `O rascunho foi salvo, mas para enviar ao orientador falta preencher: ${faltando.slice(0, 6).join('; ')}${faltando.length > 6 ? '…' : ''}.`);
        return res.redirect('/aluno/relatorio?etapa=revisao');
    }
    await relatoriosModel.enviar(req.aluno.usuario_id, req.aluno.versao_estagio, req.aluno.nome);
    const aviso = await avisarRelatorio('enviado', req.aluno.usuario_id);
    setFlash(req, 'success', 'Relatório enviado ao orientador para avaliação.' + textoDoAvisoRelatorio(aviso));
    res.redirect('/aluno/relatorio');
});

// Upload do PDF: a página envia o arquivo como application/pdf (sem multipart).
const lerPdf = express.raw({ type: 'application/pdf', limit: LIMITES.arquivoBytes });
router.post('/relatorio/arquivo', requireRelatorio, (req, res, next) => {
    lerPdf(req, res, (erro) => {
        if (erro) {
            return res.status(erro.status === 413 ? 413 : 400).json({ ok: false, mensagem: erro.status === 413
                ? `O arquivo passa de ${LIMITES.arquivoBytes / 1024 / 1024} MB. Diminua o tamanho do PDF e tente de novo.`
                : 'Não foi possível ler o arquivo enviado.' });
        }
        return next();
    });
}, async (req, res) => {
    if (!relatorioEditavel(req.aluno, req.relatorio)) {
        return res.status(409).json({ ok: false, mensagem: 'O relatório já foi enviado ao orientador e não pode ser alterado agora.' });
    }
    const arquivo = req.body;
    if (!Buffer.isBuffer(arquivo) || arquivo.length < 5 || arquivo.subarray(0, 5).toString('latin1') !== '%PDF-') {
        return res.status(400).json({ ok: false, mensagem: 'Envie o relatório em PDF.' });
    }
    let nome = 'relatorio.pdf';
    try { nome = decodeURIComponent(String(req.get('x-nome-arquivo') || nome)); } catch { /* mantém o padrão */ }
    nome = nome.replace(/[\\/\u0000-\u001f]/g, '').slice(0, 150) || 'relatorio.pdf';
    await relatoriosModel.salvarArquivo(req.aluno.usuario_id, req.aluno.versao_estagio, arquivo, nome);
    setFlash(req, 'success', 'PDF do relatório recebido. Confira o arquivo e envie ao orientador.');
    return res.json({ ok: true });
});

router.post('/relatorio/enviar', requireRelatorio, async (req, res) => {
    if (!req.relatorio || req.relatorio.formato !== 'pdf' || !relatorioEditavel(req.aluno, req.relatorio)) {
        setFlash(req, 'error', 'Envie o PDF do relatório antes de mandar ao orientador.');
        return res.redirect('/aluno/relatorio?etapa=pdf');
    }
    if (!await relatoriosModel.enviar(req.aluno.usuario_id, req.aluno.versao_estagio, req.aluno.nome)) {
        setFlash(req, 'error', 'Envie o PDF do relatório antes de mandar ao orientador.');
        return res.redirect('/aluno/relatorio?etapa=pdf');
    }
    const aviso = await avisarRelatorio('enviado', req.aluno.usuario_id);
    setFlash(req, 'success', 'Relatório enviado ao orientador para avaliação.' + textoDoAvisoRelatorio(aviso));
    res.redirect('/aluno/relatorio');
});

router.get('/relatorio/pdf', requireRelatorio, async (req, res) => {
    const pdf = await pdfDoRelatorio(req.aluno, req.relatorio);
    if (!pdf) {
        setFlash(req, 'error', 'Ainda não há relatório para baixar.');
        return res.redirect('/aluno/relatorio');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Relatorio-Estagio-${nomeParaArquivo(req.aluno.nome)}.pdf"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.send(pdf);
});

router.get('/fare/pdf', requireEstagioConcluido, async (req, res) => {
    if (!req.aluno.encerrado_em) {
        setFlash(req, 'error', 'A ata da banca fica disponível depois que o orientador conclui o estágio.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }

    try {
        const contexto = await montarContexto(req.aluno);
        if (!contexto.fare) throw new Error('ata não encontrada');
        const pdfBytes = await gerarFarePdf(dadosParaPdf({ aluno: req.aluno, ...contexto }));

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Ata-Banca-${nomeParaArquivo(req.aluno.nome)}.pdf"`);
        return res.send(Buffer.from(pdfBytes));
    } catch (err) {
        console.error('[aluno/fare/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da ata. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
});

router.get('/ficha-acompanhamento', async (req, res) => {
    const aluno = await alunosModel.buscarPorUsuarioId(req.session.user.id);
    if (aluno.supervisor_id) {
        const supervisor = await usuariosModel.buscarPorId(aluno.supervisor_id);
        aluno.supervisor_nome = supervisor ? supervisor.nome : (aluno.supervisor_nome || '');
    }
    const atividadesRegistradas = await atividadesModel.listarPorAluno(req.session.user.id);
    const atividades = atividadesRegistradas.filter((atividade) =>
        atividade.status_validacao === 'validada'
    );

    try {
        const pdfBytes = await gerarFichaAcompanhamentoPdf({
            aluno,
            atividades,
        });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Ficha-Acompanhamento-${nomeParaArquivo(aluno.nome)}.pdf"`);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        return res.send(Buffer.from(pdfBytes));
    } catch (err) {
        console.error('[aluno/ficha-acompanhamento] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da ficha de acompanhamento. Tente novamente.');
        return res.redirect('/aluno/dashboard?aba=fichas');
    }
});

router.get('/atividades', (req, res) => res.redirect('/aluno/dashboard?aba=atividades'));

// Só acessível enquanto o estágio puder receber alterações.
router.get('/nova-atividade', requireEmAndamento, async (req, res) => {
    const formData = req.session.novaAtividadeForm || {};
    delete req.session.novaAtividadeForm;

    // ?data=AAAA-MM-DD (vindo do calendário do dashboard) pré-seleciona o dia
    if (!formData.data && dataIsoValida(String(req.query.data || ''))) {
        formData.data = req.query.data;
    }

    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    res.render('aluno_nova_atividade', {
        formData,
        calendario: dadosCalendario(atividades),
        horariosTrabalho: req.aluno.horario_trabalho || {},
        diasTrabalho: DIAS_TRABALHO,
        hoje: dataLocalIso(),
        modoEdicao: false,
        atividadeId: null,
        versaoEstagio: req.aluno.versao_estagio,
    });
});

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

router.get('/atividade/:id/editar', requireEmAndamento, carregarAtividadeDoEstudante, async (req, res) => {
    const formData = req.session.editarAtividadeForm?.atividadeId === req.atividade.id
        ? req.session.editarAtividadeForm
        : {
            data: dataParaInput(req.atividade.data),
            hora_inicio: String(req.atividade.hora_inicio || '').slice(0, 5),
            hora_fim: String(req.atividade.hora_fim || '').slice(0, 5),
            descricao: req.atividade.descricao,
        };
    formData.status_validacao = req.atividade.status_validacao;
    delete req.session.editarAtividadeForm;
    const atividades = await atividadesModel.listarPorAluno(req.session.user.id);
    res.render('aluno_nova_atividade', {
        formData,
        calendario: dadosCalendario(atividades),
        horariosTrabalho: req.aluno.horario_trabalho || {},
        diasTrabalho: DIAS_TRABALHO,
        hoje: dataLocalIso(),
        modoEdicao: true,
        atividadeId: req.atividade.id,
        versaoEstagio: req.aluno.versao_estagio,
    });
});

function redirecionarAtividadeComErro(req, res, mensagem, formData, atividadeId = null) {
    if (atividadeId) {
        req.session.editarAtividadeForm = { ...formData, atividadeId };
    } else {
        req.session.novaAtividadeForm = formData;
    }
    setFlash(req, 'error', mensagem);
    return res.redirect(atividadeId ? `/aluno/atividade/${atividadeId}/editar` : '/aluno/nova-atividade');
}

async function validarDadosAtividade(formData, alunoId, ignorarAtividadeId = null) {
    const { data, hora_inicio, hora_fim } = formData;
    const descricaoNormalizada = String(formData.descricao || '').trim();
    if (!data || !hora_inicio || !hora_fim || !descricaoNormalizada) {
        return { erro: 'Preencha todos os campos da atividade.' };
    }

    if (descricaoNormalizada.length > 140) {
        return { erro: 'A descrição da atividade deve ter no máximo 140 caracteres.' };
    }

    const minutosDoDia = (horario) => {
        const correspondencia = /^(\d{2}):(\d{2})$/.exec(String(horario));
        if (!correspondencia) return null;
        const hora = Number(correspondencia[1]);
        const minuto = Number(correspondencia[2]);
        if (hora > 23 || minuto > 59) return null;
        return hora * 60 + minuto;
    };

    const inicioMinutos = minutosDoDia(hora_inicio);
    const fimMinutos = minutosDoDia(hora_fim);
    if (inicioMinutos === null || fimMinutos === null || fimMinutos <= inicioMinutos) {
        return { erro: 'O horário final deve ser posterior ao horário inicial.' };
    }

    const horasCalculadas = Number(((fimMinutos - inicioMinutos) / 60).toFixed(2));
    if (horasCalculadas > 6) {
        return { erro: 'Cada atividade pode ter no máximo 6 horas.' };
    }

    if (!dataIsoValida(data)) {
        return { erro: 'Informe uma data válida.' };
    }

    // Atividades podem ser registradas em qualquer dia, exceto domingo.
    const diaSemana = new Date(data + 'T12:00:00').getDay();
    if (diaSemana === 0) {
        return { erro: 'Não é possível registrar atividades aos domingos.' };
    }

    // limite de 6 horas registradas por dia, somando as atividades já existentes
    const totalDia = await atividadesModel.somarHorasDoDia(alunoId, data, ignorarAtividadeId);
    if (totalDia + horasCalculadas > 6) {
        const disponivel = Math.max(0, 6 - totalDia);
        const mensagem =
            'Limite de 6 horas por dia. ' +
            (disponivel > 0
                ? `Você já registrou ${totalDia}h nesta data; restam ${disponivel}h disponíveis.`
                : `Você já registrou o máximo de 6h nesta data.`);
        return { erro: mensagem };
    }

    return { erro: null, horas: horasCalculadas, descricao: descricaoNormalizada };
}

function obterFormData(body) {
    return {
        data: typeof body.data === 'string' ? body.data : '',
        hora_inicio: typeof body.hora_inicio === 'string' ? body.hora_inicio : '',
        hora_fim: typeof body.hora_fim === 'string' ? body.hora_fim : '',
        descricao: typeof body.descricao === 'string' ? body.descricao : '',
    };
}

router.post('/nova-atividade', requireEmAndamento, async (req, res) => {
    if (!conferirFormulario(req, res, '/aluno/nova-atividade')) return;
    const formData = obterFormData(req.body);
    const validacao = await validarDadosAtividade(formData, req.session.user.id);
    if (validacao.erro) {
        return redirecionarAtividadeComErro(req, res, validacao.erro, formData);
    }

    const criada = await atividadesModel.criar({
        alunoId: req.session.user.id,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: formData.hora_fim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        empresaAtual: req.aluno.empresa,
        supervisorAtual: req.aluno.supervisor_id,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!criada) {
        return redirecionarAtividadeComErro(req, res, 'O estágio ou as atividades deste dia foram alterados. Confira os dados e tente novamente.', formData);
    }

    delete req.session.novaAtividadeForm;
    setFlash(req, 'success', 'Atividade registrada com sucesso.');
    res.redirect('/aluno/atividades');
});

router.post('/atividade/:id/editar', requireEmAndamento, carregarAtividadeDoEstudante, async (req, res) => {
    if (!conferirFormulario(req, res, `/aluno/atividade/${req.atividade.id}/editar`)) return;
    const formData = {
        ...obterFormData(req.body),
        status_validacao: req.atividade.status_validacao,
    };
    const validacao = await validarDadosAtividade(formData, req.session.user.id, req.atividade.id);
    if (validacao.erro) {
        return redirecionarAtividadeComErro(req, res, validacao.erro, formData, req.atividade.id);
    }

    const resultado = await atividadesModel.atualizar({
        atividadeId: req.atividade.id,
        alunoId: req.session.user.id,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: formData.hora_fim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividade) {
        const mensagem = resultado.motivo === 'limite_diario'
            ? 'A soma das atividades deste dia ultrapassa o limite de 6 horas.'
            : 'A atividade não pode mais ser alterada porque o estágio foi concluído, arquivado ou a atividade não foi encontrada.';
        setFlash(req, 'error', mensagem);
        return res.redirect('/aluno/dashboard?aba=atividades');
    }

    delete req.session.editarAtividadeForm;
    setFlash(req, 'success', req.atividade.status_validacao === 'pendente'
        ? 'Atividade atualizada.'
        : 'Atividade atualizada e enviada novamente para avaliação do supervisor.');
    res.redirect('/aluno/dashboard?aba=atividades');
});

router.post('/atividade/:id/excluir', requireEmAndamento, carregarAtividadeDoEstudante, async (req, res) => {
    if (!conferirFormulario(req, res, '/aluno/dashboard?aba=atividades')) return;
    const resultado = await atividadesModel.excluir({
        atividadeId: req.atividade.id,
        alunoId: req.session.user.id,
        versaoAtual: req.aluno.versao_estagio,
    });
    if (!resultado.atividade) {
        setFlash(req, 'error', 'A atividade não pode ser excluída porque o estágio foi concluído, arquivado ou a atividade não foi encontrada.');
        return res.redirect('/aluno/dashboard?aba=atividades');
    }

    setFlash(req, 'success', 'Atividade excluída. As horas validadas foram removidas do total.');
    res.redirect('/aluno/dashboard?aba=atividades');
});

module.exports = router;
