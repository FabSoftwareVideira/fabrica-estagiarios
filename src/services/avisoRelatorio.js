// Avisos por e-mail do relatório descritivo de estágio:
//   enviado   → orientador (avaliar o relatório)
//   aprovado  → estudante (e o orientador lembra de agendar a banca)
//   devolvido → estudante (ajustar e reenviar, com o parecer)
// Ligáveis na tela "E-mails automáticos" (chave 'relatorio'). Nunca lança erro:
// o relatório já foi salvo; devolve { ok, desativado } para a tela avisar.
const { pool } = require('../config/database');
const { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO } = require('./email');
const { emailAtivo } = require('../models/configuracoesEmail');

let configurarEmail = obterConfiguracaoEmail;
// Permite trocar o transporte nos testes.
function usarConfiguracaoEmail(fn) { configurarEmail = fn || obterConfiguracaoEmail; }

async function pessoas(alunoId) {
    const { rows } = await pool.query(`
        SELECT u.nome AS aluno_nome, u.email AS aluno_email, o.nome AS orientador_nome, o.email AS orientador_email
        FROM alunos a JOIN usuarios u ON u.id = a.usuario_id
        LEFT JOIN usuarios o ON o.id = a.orientador_id AND o.ativo
        WHERE a.usuario_id = $1`, [alunoId]);
    return rows[0] || null;
}

function montarMensagem(tipo, dados, url, parecer) {
    const id = dados.aluno_id;
    const textos = {
        enviado: {
            para: { name: dados.orientador_nome, address: dados.orientador_email },
            assunto: `Relatório de estágio para avaliar: ${dados.aluno_nome}`,
            corpo: [`${dados.aluno_nome} enviou o relatório descritivo de estágio para a sua avaliação.`,
                'Leia o relatório e aprove-o ou devolva-o com as orientações de ajuste. Depois de aprovado, ele segue anexado ao convite da banca.'],
            link: `${url}/professor/aluno/${id}/relatorio`, botao: 'Avaliar o relatório',
        },
        aprovado: {
            para: { name: dados.aluno_nome, address: dados.aluno_email },
            assunto: 'Seu relatório de estágio foi aprovado',
            corpo: [`O orientador ${dados.orientador_nome || ''} aprovou o seu relatório descritivo de estágio.`.replace('  ', ' '),
                'Ele será anexado ao agendamento da banca. Prepare a apresentação com o seu orientador.'],
            link: `${url}/aluno/relatorio`, botao: 'Ver o relatório',
        },
        devolvido: {
            para: { name: dados.aluno_nome, address: dados.aluno_email },
            assunto: 'Seu relatório de estágio precisa de ajustes',
            corpo: [`O orientador ${dados.orientador_nome || ''} devolveu o seu relatório descritivo de estágio para ajustes.`.replace('  ', ' '),
                'Faça as correções indicadas e envie o relatório de novo.'],
            link: `${url}/aluno/relatorio`, botao: 'Ajustar o relatório',
        },
    }[tipo];
    const blocoParecer = parecer ? [`Parecer do orientador: ${parecer}`] : [];
    const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;">
            <h2 style="color:#071d41;margin:0 0 8px;">${escaparHtml(textos.assunto)}</h2>
            <p>Olá, ${escaparHtml(textos.para.name || '')}.</p>
            ${textos.corpo.map((p) => `<p>${escaparHtml(p)}</p>`).join('')}
            ${parecer ? `<blockquote style="margin:12px 0;padding:10px 14px;border-left:4px solid #1351b4;background:#f0f4fa;white-space:pre-line;"><strong>Parecer do orientador:</strong><br>${escaparHtml(parecer)}</blockquote>` : ''}
            <p><a href="${escaparHtml(textos.link)}" style="display:inline-block;padding:10px 18px;background:#1351b4;color:#ffffff;border-radius:999px;text-decoration:none;font-weight:bold;">${escaparHtml(textos.botao)}</a></p>
            ${rodapeEmailHtml()}
        </div>`;
    const text = [`Olá, ${textos.para.name || ''}.`, '', ...textos.corpo, ...blocoParecer, '', `${textos.botao}: ${textos.link}`].join('\n') + RODAPE_EMAIL_TEXTO;
    return { to: textos.para, subject: textos.assunto, html, text };
}

async function avisarRelatorio(tipo, alunoId, { parecer = '' } = {}) {
    try {
        if (!await emailAtivo('relatorio')) return { ok: true, desativado: true };
        const dados = await pessoas(alunoId);
        if (!dados) return { ok: false };
        const mensagem = montarMensagem(tipo, { ...dados, aluno_id: alunoId }, configurarEmail().urlAplicacao, parecer);
        if (!mensagem.to.address) return { ok: false, semDestinatario: true };
        const { transporte, remetente } = configurarEmail();
        let relogio;
        const limite = new Promise((_, rejeitar) => { relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado ao enviar o e-mail.')), 15000); });
        const info = await Promise.race([limite, transporte.sendMail({ from: remetente, ...mensagem })]).finally(() => clearTimeout(relogio));
        if (info && info.rejected && info.rejected.length) throw new Error('Destinatário recusado pelo servidor de e-mail.');
        return { ok: true };
    } catch (erro) {
        console.error('[relatorio] não foi possível enviar o aviso por e-mail:', erro.message);
        return { ok: false };
    }
}

module.exports = { avisarRelatorio, montarMensagem, usarConfiguracaoEmail };
