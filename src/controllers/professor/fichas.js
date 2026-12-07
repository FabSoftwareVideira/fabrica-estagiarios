// Painel de fichas e fichas do estudante para impressão.
const { setFlash } = require('../../middleware/auth');
const atividadesModel = require('../../models/atividades');
const faasModel = require('../../models/faas');
const facsModel = require('../../models/facs');
const faresModel = require('../../models/fares');
const { gerarFaaPdf } = require('../../services/faaPdf');
const { gerarFichaAcompanhamentoPdf } = require('../../services/fichaAcompanhamentoPdf');
const { RESULTADOS } = require('../../utils/ata');
const { dataParaInput } = require('../../utils/datas');
const { enviarPdf } = require('../../utils/respostas');

async function painel(req, res) {
    const orientandos = await faresModel.listarPorOrientador(req.session.user.id);

    res.render('professor_fichas', {
        supervisionados: await facsModel.listarPorSupervisor(req.session.user.id),
        prontos: orientandos.filter((o) => o.status === 'concluido' && !o.encerrado_em),
        andamento: orientandos.filter((o) => o.status === 'em_andamento'),
        encerrados: orientandos.filter((o) => o.encerrado_em),
        RESULTADOS,
    });
}

// ── Fichas do aluno para impressão (quem pode ver o estudante) ────────
async function fichaAcompanhamento(req, res) {
    const atividades = await atividadesModel.listarPorAluno(req.aluno.usuario_id);
    try {
        const bytes = await gerarFichaAcompanhamentoPdf({ aluno: req.aluno, atividades });
        return enviarPdf(res, 'Ficha-Acompanhamento', req.aluno.nome, bytes);
    } catch (err) {
        console.error('[professor/ficha-acompanhamento] erro:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar a ficha de acompanhamento.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
}

async function faaPdf(req, res) {
    const faa = await faasModel.buscarPorAluno(req.aluno.usuario_id);
    if (!faa) {
        setFlash(req, 'error', 'O estagiário ainda não preencheu a FAA.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
    try {
        const bytes = await gerarFaaPdf({
            aluno: req.aluno,
            empresa: req.aluno.empresa || faa.empresa,
            periodo: faa.periodo,
            notas: faa.notas,
            atividades: faa.atividades,
            respostas: faa.respostas,
            comentarios: faa.comentarios,
            dataAssinatura: dataParaInput(faa.data_assinatura),
        });
        return enviarPdf(res, 'FAA', req.aluno.nome, bytes);
    } catch (err) {
        console.error('[professor/faa/pdf] erro:', err.message);
        setFlash(req, 'error', 'Não foi possível gerar o PDF da FAA.');
        return res.redirect('/professor/aluno/' + req.aluno.usuario_id);
    }
}

module.exports = { painel, fichaAcompanhamento, faaPdf };
