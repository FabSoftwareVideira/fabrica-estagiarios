// Relatório semanal dos supervisores: programação e envio manual.
const { setFlash } = require('../../middleware/auth');
const relatorioSemanalModel = require('../../models/relatorioSemanal');
const { executar: enviarRelatorioSemanal } = require('../../scripts/enviarRelatorioSemanalSupervisores');

async function formulario(req, res) {
    const [configuracao, destinatarios] = await Promise.all([
        relatorioSemanalModel.buscarConfiguracao(),
        relatorioSemanalModel.listarDestinatarios(),
    ]);

    res.render('professor_relatorio_semanal', { configuracao, destinatarios });
}

async function salvar(req, res) {
    const diaSemana = typeof req.body.dia_semana === 'string' && /^[0-6]$/.test(req.body.dia_semana)
        ? Number(req.body.dia_semana)
        : NaN;
    const horario = typeof req.body.horario === 'string' ? req.body.horario : '';
    const habilitado = req.body.habilitado === 'on';

    if (!Number.isInteger(diaSemana) || diaSemana < 0 || diaSemana > 6
        || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(horario)
        || Number(horario.slice(3)) % 15 !== 0) {
        setFlash(req, 'error', 'Escolha um dia da semana e um horário válido, em intervalos de 15 minutos.');
        return res.redirect('/professor/relatorio-semanal');
    }

    await relatorioSemanalModel.salvarConfiguracao({ habilitado, diaSemana, horario });
    setFlash(req, 'success', habilitado
        ? 'Relatório semanal ativado e programação salva.'
        : 'Envio semanal desativado. A programação foi salva.');
    res.redirect('/professor/relatorio-semanal');
}

async function enviarAgora(req, res) {
    try {
        const resultado = await enviarRelatorioSemanal({ forcar: true });
        if (!resultado.enviado) {
            setFlash(req, 'success', 'Nenhum professor elegível para receber o relatório no momento.');
        } else {
            setFlash(req, 'success', `Resumo enviado em uma única mensagem para ${resultado.destinatarios} supervisor(es) em cópia oculta, com ${resultado.estudantes} estudante(s).`);
        }
    } catch (erro) {
        console.error('[professor/relatorio-semanal] erro no envio manual:', erro.message);
        const mensagem = erro.code === 'EAUTH' || erro.responseCode === 535
            ? 'O servidor de e-mail rejeitou as credenciais SMTP. Confira SMTP_USER e SMTP_PASS na aba Environment do Dokploy.'
            : 'Não foi possível enviar o relatório agora. Confira a configuração de e-mail e tente novamente.';
        setFlash(req, 'error', mensagem);
    }
    res.redirect('/professor/relatorio-semanal');
}

module.exports = { formulario, salvar, enviarAgora };
