// E-mail ao supervisor externo quando a conta dele é aprovada (pelo setor, ou já
// na aprovação do estágio que ele supervisiona): como entrar e quem ele
// acompanha. Ligável na tela "E-mails automáticos" (chave 'supervisor_acesso').
// Nunca lança erro: a aprovação já foi gravada.
const { pool } = require('../config/database');
const { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO } = require('./email');
const { emailAtivo } = require('../models/configuracoesEmail');

let configurarEmail = obterConfiguracaoEmail;
// Permite trocar o transporte nos testes.
function usarConfiguracaoEmail(fn) { configurarEmail = fn || obterConfiguracaoEmail; }

function montarMensagem({ nome, email, estudantes }, link) {
    const assunto = 'Seu acesso como supervisor de estágio';
    const quem = estudantes.length
        ? `Você foi cadastrado como supervisor do estágio de ${estudantes.join(', ')}.`
        : 'Sua conta de supervisor de estágio foi aprovada.';
    const corpo = [
        quem,
        `Para entrar, use o botão "Entrar com Google" com a conta Google deste e-mail (${email}). Se este e-mail não for uma conta Google, procure o setor de estágios para trocar o endereço.`,
        'No sistema você valida as atividades registradas pelo estagiário e, ao final, preenche a avaliação (FAC).',
    ];
    const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;">
            <h2 style="color:#071d41;margin:0 0 8px;">${escaparHtml(assunto)}</h2>
            <p>Olá, ${escaparHtml(nome)}.</p>
            ${corpo.map((p) => `<p>${escaparHtml(p)}</p>`).join('')}
            <p><a href="${escaparHtml(link)}" style="display:inline-block;padding:10px 18px;background:#1351b4;color:#ffffff;border-radius:999px;text-decoration:none;font-weight:bold;">Entrar no sistema</a></p>
            ${rodapeEmailHtml()}
        </div>`;
    const text = [`Olá, ${nome}.`, '', ...corpo, '', `Entrar no sistema: ${link}`].join('\n') + RODAPE_EMAIL_TEXTO;
    return { to: { name: nome, address: email }, subject: assunto, html, text };
}

async function avisarAcessoSupervisor(supervisorId) {
    try {
        if (!await emailAtivo('supervisor_acesso')) return { ok: true, desativado: true };
        const { rows } = await pool.query(`
            SELECT u.nome, u.email,
                   COALESCE(ARRAY(SELECT e.nome FROM alunos a JOIN usuarios e ON e.id = a.usuario_id
                                  WHERE a.supervisor_id = u.id AND NOT a.arquivado AND a.status <> 'lista_espera'
                                  ORDER BY e.nome), '{}') AS estudantes
            FROM usuarios u JOIN professores p ON p.usuario_id = u.id
            WHERE u.id = $1 AND u.ativo AND p.cargo = 'supervisor' AND p.aprovado`, [supervisorId]);
        if (!rows[0]) return { ok: false };
        const { transporte, remetente, urlAplicacao } = configurarEmail();
        let relogio;
        const limite = new Promise((_, rejeitar) => { relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado ao enviar o e-mail.')), 15000); });
        const info = await Promise.race([limite, transporte.sendMail({ from: remetente, ...montarMensagem(rows[0], `${urlAplicacao}/login`) })])
            .finally(() => clearTimeout(relogio));
        if (info && info.rejected && info.rejected.length) throw new Error('Destinatário recusado pelo servidor de e-mail.');
        return { ok: true };
    } catch (erro) {
        console.error('[supervisor] não foi possível enviar o e-mail de acesso:', erro.message);
        return { ok: false };
    }
}

module.exports = { avisarAcessoSupervisor, montarMensagem, usarConfiguracaoEmail };
