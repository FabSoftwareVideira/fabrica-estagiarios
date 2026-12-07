const nodemailer = require('nodemailer');
const { emHomologacao } = require('../config/ambiente');

// Na homologação, as variáveis SMTP_* são ignoradas: mesmo que alguém copie as da
// produção, nenhum e-mail sai para pessoas reais.
const SMTP_HOMOLOGACAO = { SMTP_HOST: 'mailpit-homologacao', SMTP_PORT: '1025', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: 'Homologação <homologacao@exemplo.test>' };

function escaparHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, (caractere) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[caractere]);
}

function obterConfiguracaoEmail() {
    const { APP_ENV, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, APP_URL } = emHomologacao()
        ? { ...process.env, ...SMTP_HOMOLOGACAO }
        : process.env;
    const smtpHost = String(SMTP_HOST || '').trim();
    const smtpUser = String(SMTP_USER || '').trim();
    const senhaInformada = String(SMTP_PASS || '').trim();
    // O Google exibe a senha de app em quatro blocos separados por espaços;
    // esses espaços são apenas visuais e não fazem parte da credencial SMTP.
    const smtpPass = smtpHost.toLowerCase() === 'smtp.gmail.com'
        ? senhaInformada.replace(/\s/g, '')
        : senhaInformada;
    const autenticacaoConfigurada = Boolean(smtpUser && smtpPass);

    if (!smtpHost) {
        throw new Error('Configure SMTP_HOST no ambiente.');
    }

    if (APP_ENV !== 'development' && !emHomologacao() && !autenticacaoConfigurada) {
        throw new Error('Configure SMTP_USER e SMTP_PASS no ambiente de produção.');
    }

    if (!APP_URL) {
        throw new Error('Configure APP_URL com a URL pública da aplicação.');
    }

    let urlAplicacao;
    try {
        urlAplicacao = new URL(APP_URL);
    } catch {
        throw new Error('APP_URL precisa ser uma URL válida, por exemplo https://estagios.exemplo.br.');
    }

    if (!['http:', 'https:'].includes(urlAplicacao.protocol)) {
        throw new Error('APP_URL precisa usar HTTP ou HTTPS.');
    }

    return {
        urlAplicacao: urlAplicacao.origin,
        remetente: SMTP_FROM || smtpUser,
        enderecoRemetente: smtpUser || 'homologacao@exemplo.test',
        transporte: nodemailer.createTransport({
            host: smtpHost,
            port: Number(SMTP_PORT) || 587,
            secure: Number(SMTP_PORT) === 465,
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 60000,
            ...(autenticacaoConfigurada ? { auth: { user: smtpUser, pass: smtpPass } } : {}),
        }),
    };
}

// Rodapé de todos os e-mails do sistema: avisa que a mensagem é automática e
// traz o crédito da Fábrica de Software, como no rodapé do site.
const FABRICA_URL = 'https://fabrica.videira.ifc.edu.br';
const CONTATO_SETOR = 'estagios.videira@ifc.edu.br';
const AVISO_AUTOMATICO = 'Este é um e-mail automático do Sistema de Controle de Estágio do IFC Campus Videira e não precisa ser respondido.'
    + ` Em caso de dúvida, procure o setor de estágios (${CONTATO_SETOR}).`;
const CREDITO = 'Desenvolvido pela Fábrica de Software do IFC Campus Videira';

function rodapeEmailHtml() {
    return `
        <div style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6b7280;">
            <p style="margin:0 0 6px;">${escaparHtml(AVISO_AUTOMATICO)}</p>
            <p style="margin:0;">Desenvolvido pela <a href="${FABRICA_URL}" style="color:#6b7280;">Fábrica de Software do IFC Campus Videira</a></p>
        </div>`;
}

const RODAPE_EMAIL_TEXTO = ['', '', '--', AVISO_AUTOMATICO, `${CREDITO}: ${FABRICA_URL}`].join('\n');

module.exports = { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO };
