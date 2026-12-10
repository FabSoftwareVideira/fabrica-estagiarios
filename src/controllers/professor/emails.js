// E-mails automáticos (administrador e setor de estágios).
const { setFlash } = require('../../middleware/auth');
const relatorioSemanalModel = require('../../models/relatorioSemanal');
const configuracoesEmailModel = require('../../models/configuracoesEmail');
const { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO } = require('../../services/email');
const { emHomologacao } = require('../../config/ambiente');

let configurarEmail = obterConfiguracaoEmail;
// Permite trocar o transporte nos testes.
function usarConfiguracaoEmail(fn) { configurarEmail = fn || obterConfiguracaoEmail; }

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

// Envia um e-mail de teste para quem clicou e mostra o erro exato, se houver.
// Os e-mails automáticos nunca travam a tela quando o envio falha (só registram
// no log); aqui dá para ver o motivo sem acessar o servidor.
async function testar(req, res) {
    const para = req.session.user.email;
    let servidor = '';
    try {
        const { transporte, remetente, urlAplicacao } = configurarEmail();
        const opcoes = transporte.options || {};
        servidor = opcoes.host ? ` (servidor ${opcoes.host}:${opcoes.port})` : '';
        const assunto = 'Teste de envio do Sistema de Controle de Estágio';
        const texto = `Se você recebeu esta mensagem, o envio de e-mails do sistema (${urlAplicacao}) está funcionando.`;
        let relogio;
        const limite = new Promise((_, rejeitar) => { relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado: o servidor de e-mail não respondeu em 15 segundos.')), 15000); });
        const info = await Promise.race([limite, transporte.sendMail({
            from: remetente, to: para, subject: assunto,
            text: texto + RODAPE_EMAIL_TEXTO,
            html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;"><p>${escaparHtml(texto)}</p>${rodapeEmailHtml()}</div>`,
        })]).finally(() => clearTimeout(relogio));
        if (info && info.rejected && info.rejected.length) throw new Error('Destinatário recusado pelo servidor de e-mail.');
        setFlash(req, 'success', emHomologacao()
            ? `E-mail de teste enviado para ${para}${servidor}. Confira em Administração > E-mails de teste.`
            : `E-mail de teste enviado para ${para}${servidor}. Confira a caixa de entrada.`);
    } catch (erro) {
        console.error('[emails] teste de envio falhou:', erro.message);
        setFlash(req, 'error', `O e-mail de teste não foi enviado${servidor}: ${erro.message}${erro.code ? ` [${erro.code}]` : ''}`);
    }
    res.redirect('/professor/emails');
}

module.exports = { formulario, salvar, testar, usarConfiguracaoEmail };
