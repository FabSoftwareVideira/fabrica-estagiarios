// E-mails automáticos (administrador e setor de estágios).
const { setFlash } = require('../../middleware/auth');
const relatorioSemanalModel = require('../../models/relatorioSemanal');
const configuracoesEmailModel = require('../../models/configuracoesEmail');

// ── E-mails automáticos (administrador e setor de estágios) ───────────────
async function formulario(req, res) {
    const [tipos, relatorio] = await Promise.all([
        configuracoesEmailModel.listar(),
        relatorioSemanalModel.buscarConfiguracao(),
    ]);
    res.render('professor_emails', { tipos, relatorio });
}

async function salvar(req, res) {
    // caixa desmarcada não é enviada pelo navegador: ausente = desligado
    const marcados = new Set([].concat(req.body.ativos || []));
    await configuracoesEmailModel.definir(
        Object.fromEntries(configuracoesEmailModel.CHAVES.map((chave) => [chave, marcados.has(chave)])),
        req.session.user.id);
    const relatorio = await relatorioSemanalModel.buscarConfiguracao();
    if (relatorio) {
        await relatorioSemanalModel.salvarConfiguracao({
            habilitado: marcados.has('relatorio_semanal'),
            diaSemana: Number(relatorio.dia_semana),
            horario: relatorio.horario,
        });
    }
    setFlash(req, 'success', 'Configuração dos e-mails automáticos salva.');
    res.redirect('/professor/emails');
}

module.exports = { formulario, salvar };
