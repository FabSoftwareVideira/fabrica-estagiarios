// E-mail ao orientador escolhido pelo estudante: há um estágio para aprovar.
// Ligável na tela "E-mails automáticos" (chave 'estagio_aprovar'). O setor de
// estágios não recebe e-mail: vê o destaque nas telas. Nunca lança erro, porque
// a solicitação já foi salva.
const { pool } = require('../config/database');
const { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO } = require('./email');
const { emailAtivo } = require('../models/configuracoesEmail');

let configurarEmail = obterConfiguracaoEmail;
// Permite trocar o transporte nos testes.
function usarConfiguracaoEmail(fn) { configurarEmail = fn || obterConfiguracaoEmail; }

function montarMensagem({ orientador_nome: orientador, orientador_email: email, estudante, curso, concedente }, link) {
    const assunto = `Estágio para aprovar: ${estudante}`;
    const corpo = [
        `${estudante} (${curso || 'curso não informado'}) cadastrou o estágio em ${concedente || 'concedente não informada'} e indicou você como orientador.`,
        'Confira os dados e aprove o cadastro. Só depois da aprovação o estudante pode registrar atividades. O setor de estágios também pode aprovar.',
    ];
    const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;">
            <h2 style="color:#071d41;margin:0 0 8px;">${escaparHtml(assunto)}</h2>
            <p>Olá, ${escaparHtml(orientador)}.</p>
            ${corpo.map((p) => `<p>${escaparHtml(p)}</p>`).join('')}
            <p><a href="${escaparHtml(link)}" style="display:inline-block;padding:10px 18px;background:#1351b4;color:#ffffff;border-radius:999px;text-decoration:none;font-weight:bold;">Revisar e aprovar</a></p>
            ${rodapeEmailHtml()}
        </div>`;
    const text = [`Olá, ${orientador}.`, '', ...corpo, '', `Revisar e aprovar: ${link}`].join('\n') + RODAPE_EMAIL_TEXTO;
    return { to: { name: orientador, address: email }, subject: assunto, html, text };
}

async function avisarOrientador(alunoId) {
    try {
        if (!await emailAtivo('estagio_aprovar')) return { ok: true, desativado: true };
        const { rows } = await pool.query(`
            SELECT r.id, u.nome AS estudante, a.curso, o.nome AS orientador_nome, o.email AS orientador_email, COALESCE(c.nome, r.dados #>> '{ficha,nome}') AS concedente
            FROM estagios_rascunhos r
            JOIN alunos a ON a.usuario_id = r.aluno_id
            JOIN usuarios u ON u.id = a.usuario_id
            JOIN usuarios o ON o.id::text = r.dados->>'orientador_id' AND o.ativo
            LEFT JOIN concedentes c ON c.id::text = r.dados->>'concedente_id'
            WHERE r.aluno_id = $1 AND r.enviado_em IS NOT NULL`, [alunoId]);
        if (!rows[0]) return { ok: false };
        const { transporte, remetente, urlAplicacao } = configurarEmail();
        const mensagem = montarMensagem(rows[0], `${urlAplicacao}/professor/estagios/novo?rascunho=${rows[0].id}`);
        let relogio;
        const limite = new Promise((_, rejeitar) => { relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado ao enviar o e-mail.')), 15000); });
        const info = await Promise.race([limite, transporte.sendMail({ from: remetente, ...mensagem })]).finally(() => clearTimeout(relogio));
        if (info && info.rejected && info.rejected.length) throw new Error('Destinatário recusado pelo servidor de e-mail.');
        return { ok: true };
    } catch (erro) {
        console.error('[solicitacao] não foi possível avisar o orientador por e-mail:', erro.message);
        return { ok: false };
    }
}

module.exports = { avisarOrientador, montarMensagem, usarConfiguracaoEmail };
