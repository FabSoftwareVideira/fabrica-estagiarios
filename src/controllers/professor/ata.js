// Ata da banca (FARE): preenchimento, PDF, reabertura e recebimento pelo SIPAC.
const { setFlash } = require('../../middleware/auth');
const faasModel = require('../../models/faas');
const faposModel = require('../../models/fapos');
const facsModel = require('../../models/facs');
const bancasModel = require('../../models/bancas');
const faresModel = require('../../models/fares');
const { gerarFarePdf } = require('../../services/farePdf');
const { montarContexto, dadosParaPdf } = require('../../services/ataDados');
const { CRITERIOS_BANCA, RESULTADOS, ehNumero, notaDaFaa, calcularAta } = require('../../utils/ata');
const { veTodosOsEstagios } = require('../../config/papeis');
const { dataLocalIso, dataIsoValida, periodoDasAtividades } = require('../../utils/datas');
const { conferirFormulario } = require('../../utils/versaoEstagio');
const { enviarPdf } = require('../../utils/respostas');
const { avisar, resolver } = require('../../services/notificacoes');

// ── Ata da banca (FARE) ──────────────────────────────────────────────────
async function formulario(req, res) {
    const { aluno } = req;
    const { fapo, faa, fare, atividades, fac } = await montarContexto(aluno);
    const agendamento = await bancasModel.buscarPorAluno(aluno.usuario_id);
    const bancaAtiva = agendamento && agendamento.situacao !== 'cancelada' ? agendamento : null;
    const rascunho = req.session.fareForm || null;
    delete req.session.fareForm;

    const base = fare || {
        periodo: periodoDasAtividades(atividades),
        nota_fac: null,
        nota_faa_manual: null,
        banca: [[null, null, null], [null, null, null], [null, null, null]],
        avaliador_1: bancaAtiva?.avaliador_1_nome || '',
        avaliador_2: bancaAtiva?.avaliador_2_nome || '',
        resultado: null,
        corrigir_relatorio_ate: '',
        refazer_apresentacao_ate: '',
        comentarios: '',
        data_ata: bancaAtiva?.data || dataLocalIso(),
    };
    const valores = rascunho ? { ...base, ...rascunho } : base;
    if (fac && !aluno.encerrado_em) valores.nota_fac = fac.nota;
    if (!valores.data_ata) valores.data_ata = dataLocalIso();

    res.render('professor_fare', {
        aluno,
        encerrado: Boolean(aluno.encerrado_em),
        fare,
        fapo,
        fac,
        faa,
        notaFaa: faa ? notaDaFaa(faa) : null,
        valores,
        criterios: CRITERIOS_BANCA,
        RESULTADOS,
        orientadorNome: req.session.user.nome,
        calculo: calcularAta({
            fac: valores.nota_fac,
            fapo: fapo ? fapo.nota : null,
            faa: faa ? notaDaFaa(faa) : valores.nota_faa_manual,
            banca: valores.banca,
        }),
    });
}

function lerNota(valor, rotulo, erros) {
    const bruto = String(valor ?? '').trim().replace(',', '.');
    if (bruto === '') return null;
    const n = Number(bruto);
    if (!Number.isFinite(n) || n < 0 || n > 10) {
        erros.push(`${rotulo} deve estar entre 0 e 10`);
        return null;
    }
    return Math.round(n * 10) / 10;
}

function lerData(valor, rotulo, erros) {
    const iso = String(valor || '').trim();
    if (!iso) return '';
    if (!dataIsoValida(iso)) {
        erros.push(`${rotulo} é inválida`);
        return '';
    }
    return iso;
}

async function salvar(req, res) {
    const { aluno } = req;
    const voltar = `/professor/aluno/${aluno.usuario_id}/fare`;
    if (!conferirFormulario(req, res, voltar)) return;

    if (aluno.encerrado_em) {
        setFlash(req, 'error', 'Este estágio já foi encerrado. Reabra a ata para alterar.');
        return res.redirect(voltar);
    }

    const fac = await facsModel.buscarPorAluno(aluno.usuario_id);
    const finalizar = req.body.acao === 'finalizar';
    const erros = [];

    const resultado = Object.keys(RESULTADOS).includes(req.body.resultado) ? req.body.resultado : null;
    const ressalva = resultado === 'aprovado_ressalva';

    const corrigirMarcado = ressalva && req.body.corrigir_relatorio === 'on';
    const refazerMarcado = ressalva && req.body.refazer_apresentacao === 'on';

    const valores = {
        periodo: String(req.body.periodo || '').trim().slice(0, 80),
        nota_fac: fac ? fac.nota : lerNota(req.body.nota_fac, 'A nota da FAC', erros),
        nota_faa_manual: lerNota(req.body.nota_faa_manual, 'A nota da FAA', erros),
        banca: CRITERIOS_BANCA.map((criterio, i) =>
            [1, 2, 3].map((n) => lerNota(req.body[`banca_${i + 1}_${n}`], `A nota de ${criterio.titulo.toLowerCase()} (N${n})`, erros))),
        avaliador_1: String(req.body.avaliador_1 || '').trim().slice(0, 150),
        avaliador_2: String(req.body.avaliador_2 || '').trim().slice(0, 150),
        resultado,
        corrigir_relatorio_ate: corrigirMarcado ? lerData(req.body.corrigir_relatorio_ate, 'A data para corrigir o relatório', erros) : '',
        refazer_apresentacao_ate: refazerMarcado ? lerData(req.body.refazer_apresentacao_ate, 'A data para refazer a apresentação', erros) : '',
        comentarios: String(req.body.comentarios || '').trim().slice(0, 600),
        data_ata: lerData(req.body.data_ata, 'A data da ata', erros),
    };

    const lembrarFormulario = () => {
        req.session.fareForm = valores;
    };

    if (erros.length > 0) {
        lembrarFormulario();
        setFlash(req, 'error', `${erros[0]}.`);
        return res.redirect(voltar);
    }

    const fapo = await faposModel.buscarPorAluno(aluno.usuario_id);
    const faa = await faasModel.buscarPorAluno(aluno.usuario_id);

    if (finalizar) {
        const faltando = [];
        if (!valores.periodo) faltando.push('período do estágio');
        if (!fapo) faltando.push('FAPO (preencha antes a ficha do orientador)');
        if (valores.nota_fac === null) faltando.push('nota da FAC');
        if (!faa && valores.nota_faa_manual === null) faltando.push('nota da FAA');
        if (valores.banca.some((linha) => linha.some((n) => !ehNumero(n)))) faltando.push('as 9 notas da banca');
        if (!valores.avaliador_1 || !valores.avaliador_2) faltando.push('nome dos dois avaliadores');
        if (!valores.resultado) faltando.push('resultado da banca');
        if (ressalva && !valores.corrigir_relatorio_ate && !valores.refazer_apresentacao_ate) {
            faltando.push('o que o estagiário deve fazer na ressalva, com a data limite');
        }
        if (!valores.data_ata) faltando.push('data da ata');

        if (faltando.length > 0) {
            lembrarFormulario();
            setFlash(req, 'error', `Para concluir o estágio, falta: ${faltando.join('; ')}.`);
            return res.redirect(voltar);
        }
    }

    try {
        await faresModel.salvar({
            alunoId: aluno.usuario_id,
            periodo: valores.periodo,
            notaFac: valores.nota_fac,
            // só vale quando o aluno não preencheu a FAA no sistema
            notaFaaManual: faa ? null : valores.nota_faa_manual,
            banca: valores.banca,
            avaliador1: valores.avaliador_1,
            avaliador2: valores.avaliador_2,
            resultado: valores.resultado,
            corrigirRelatorioAte: valores.corrigir_relatorio_ate,
            refazerApresentacaoAte: valores.refazer_apresentacao_ate,
            comentarios: valores.comentarios,
            dataAta: valores.data_ata,
            contexto: { versao: aluno.versao_estagio, papel: 'orientador_id', usuarioId: req.session.user.id },
        });

        if (finalizar) {
            if (!await faresModel.encerrar(aluno.usuario_id, aluno.versao_estagio, req.session.user.id)) {
                setFlash(req, 'error', 'O estágio foi alterado. Atualize a página antes de concluir.');
                return res.redirect(voltar);
            }
            setFlash(req, 'success', 'Estágio concluído. A ata está pronta para impressão e o estagiário agora só pode consultar e imprimir as fichas.');
        } else {
            setFlash(req, 'success', 'Rascunho da ata salvo.');
        }
    } catch (err) {
        console.error('[professor/fare] erro ao salvar ata:', err.message);
        lembrarFormulario();
        setFlash(req, 'error', 'Não foi possível salvar a ata. Tente novamente.');
    }
    res.redirect(voltar);
}

async function pdf(req, res) {
    const { aluno } = req;
    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o professor orientador do estagiário pode gerar a ata.');
        return res.redirect('/professor/aluno/' + aluno.usuario_id);
    }

    const contexto = await montarContexto(aluno);
    if (!contexto.fare) {
        setFlash(req, 'error', 'Salve a ata antes de gerar o PDF.');
        return res.redirect(`/professor/aluno/${aluno.usuario_id}/fare`);
    }

    try {
        const bytes = await gerarFarePdf(dadosParaPdf({ aluno, ...contexto, orientadorNome: req.session.user.nome }));
        return enviarPdf(res, 'Ata-Banca', aluno.nome, bytes);
    } catch (err) {
        console.error('[professor/fare/pdf] erro ao gerar PDF:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da ata. Tente novamente.');
        return res.redirect(`/professor/aluno/${aluno.usuario_id}/fare`);
    }
}

// reabrir: o orientador (ou um admin) desfaz o encerramento para corrigir algo
async function reabrir(req, res) {
    const { aluno } = req;
    const ehOrientador = Number(aluno.orientador_id) === Number(req.session.user.id);
    if (!ehOrientador && req.session.user.cargo !== 'admin') {
        setFlash(req, 'error', 'Apenas o orientador ou um administrador pode reabrir o estágio.');
        return res.redirect('/professor/aluno/' + aluno.usuario_id);
    }

    await faresModel.reabrir(aluno.usuario_id);
    await resolver('ata_publicada', aluno.usuario_id);
    setFlash(req, 'success', 'Estágio reaberto. O estagiário volta a poder editar a FAA e a ata pode ser alterada.');
    res.redirect(ehOrientador ? `/professor/aluno/${aluno.usuario_id}/fare` : '/professor/aluno/' + aluno.usuario_id);
}

// ── Ata da banca no SIPAC ────────────────────────────────────────────────
// 1) O orientador publica a ata no SIPAC (fora do sistema), com os membros da
//    banca como assinantes, e informa aqui o número do documento.
// 2) O setor de estágios confere e registra o recebimento, o que conclui o
//    processo do estágio.
const REFERENCIA_MAX = 100;

async function publicarSipac(req, res) {
    const { aluno } = req;
    const voltar = `/professor/aluno/${aluno.usuario_id}#ata-sipac`;
    if (Number(aluno.orientador_id) !== Number(req.session.user.id)) {
        setFlash(req, 'error', 'Apenas o orientador do estagiário informa a publicação da ata no SIPAC.');
        return res.redirect(voltar);
    }
    if (req.body.desfazer === '1') {
        if (await faresModel.desfazerPublicacaoSipac(aluno.usuario_id)) {
            await resolver('ata_publicada', aluno.usuario_id);
            setFlash(req, 'success', 'A publicação da ata no SIPAC foi desfeita. Publique de novo quando estiver pronta.');
        } else {
            setFlash(req, 'error', 'Não há publicação para desfazer: o setor de estágios já registrou o recebimento.');
        }
        return res.redirect(voltar);
    }
    const referencia = String(req.body.referencia || '').trim();
    if (!referencia) {
        setFlash(req, 'error', 'Informe o número do documento no SIPAC para o setor de estágios localizar a ata.');
        return res.redirect(voltar);
    }
    if (referencia.length > REFERENCIA_MAX) {
        setFlash(req, 'error', `O número do documento deve ter até ${REFERENCIA_MAX} caracteres.`);
        return res.redirect(voltar);
    }
    const jaPublicada = Boolean(aluno.ata_publicada_em);
    if (!await faresModel.publicarAtaSipac(aluno.usuario_id, { porId: req.session.user.id, referencia })) {
        setFlash(req, 'error', aluno.encerrado_em
            ? 'O setor de estágios já registrou o recebimento desta ata.'
            : 'Conclua a ata da banca no sistema antes de publicá-la no SIPAC.');
        return res.redirect(voltar);
    }
    if (!jaPublicada) await avisar('ata_publicada', aluno.usuario_id, [], { setor: true, autor: req.session.user.id });
    setFlash(req, 'success', jaPublicada
        ? 'Número do documento no SIPAC atualizado.'
        : `Publicação da ata de ${aluno.nome} informada. O setor de estágios vai conferir no SIPAC e registrar o recebimento.`);
    res.redirect(voltar);
}

async function registrarSipac(req, res) {
    const { aluno } = req;
    const voltar = req.body.voltar === 'acompanhamento' ? '/professor/acompanhamento' : `/professor/aluno/${aluno.usuario_id}`;
    if (!veTodosOsEstagios(req.session.user)) {
        setFlash(req, 'error', 'Apenas o setor de estágios registra o recebimento da ata pelo SIPAC.');
        return res.redirect(`/professor/aluno/${aluno.usuario_id}`);
    }
    if (req.body.desfazer === '1') {
        await faresModel.desmarcarAtaSipac(aluno.usuario_id);
        setFlash(req, 'success', `O recebimento da ata de ${aluno.nome} foi desfeito. O estágio volta a aguardar a ata no SIPAC.`);
        return res.redirect(voltar);
    }
    const referencia = String(req.body.referencia || '').trim().slice(0, 100);
    if (!await faresModel.marcarAtaSipac(aluno.usuario_id, { porId: req.session.user.id, referencia })) {
        setFlash(req, 'error', aluno.encerrado_em
            ? 'O recebimento da ata já estava registrado.'
            : 'A ata da banca ainda não foi concluída pelo orientador no sistema.');
        return res.redirect(voltar);
    }
    await resolver('ata_publicada', aluno.usuario_id);
    setFlash(req, 'success', `Ata de ${aluno.nome} registrada como recebida pelo SIPAC. O processo do estágio está concluído.`);
    res.redirect(voltar);
}

module.exports = { formulario, salvar, pdf, reabrir, publicarSipac, registrarSipac };
