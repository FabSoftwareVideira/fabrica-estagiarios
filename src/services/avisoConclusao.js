// Aviso por e-mail quando o estagiário cumpre a carga horária (horas validadas
// pelo supervisor). Cada pessoa recebe as próprias tarefas da etapa final:
//   orientador: escrever o relatório com o estudante, preencher a FAPO e marcar a banca
//   supervisor: preencher a FAC
//   estudante:  escrever o relatório com o orientador e preencher a FAA
// Cada estágio gera um único aviso (alunos.aviso_conclusao_versao).
const { pool } = require('../config/database');
const { obterConfiguracaoEmail, escaparHtml } = require('./email');

let configurarEmail = obterConfiguracaoEmail;
// Permite trocar o transporte nos testes.
function usarConfiguracaoEmail(fn) { configurarEmail = fn || obterConfiguracaoEmail; }

const LIMITE_ENVIO_MS = 15000;

function montarMensagens(dados, urlAplicacao) {
    const aluno = dados.aluno_nome;
    const base = `${urlAplicacao}`;
    const resumo = `${aluno} cumpriu as ${Number(dados.carga_horaria)} horas de estágio${dados.empresa ? ` em ${dados.empresa}` : ''}, já validadas pelo supervisor.`;
    const pessoas = [
        {
            papel: 'orientador', nome: dados.orientador_nome, email: dados.orientador_email,
            assunto: `Estágio concluído: ${aluno} — relatório, FAPO e banca`,
            tarefas: [
                ['Escrever o relatório final de estágio em conjunto com o estudante.', null],
                ['Preencher a FAPO (avaliação do orientador).', `${base}/professor/aluno/${dados.aluno_id}/fapo`],
                ['Agendar a banca de avaliação.', `${base}/professor/aluno/${dados.aluno_id}/banca`],
            ],
            link: `${base}/professor/aluno/${dados.aluno_id}`,
        },
        {
            papel: 'supervisor', nome: dados.supervisor_nome, email: dados.supervisor_email,
            assunto: `Estágio concluído: ${aluno} — preencha a FAC`,
            tarefas: [
                ['Preencher a FAC (avaliação do supervisor). A nota entra na ata da banca.', `${base}/professor/aluno/${dados.aluno_id}/fac`],
            ],
            link: `${base}/professor/aluno/${dados.aluno_id}`,
        },
        {
            papel: 'estudante', nome: aluno, email: dados.aluno_email,
            assunto: 'Você concluiu as horas do estágio — próximos passos',
            tarefas: [
                [`Escrever o relatório final de estágio em conjunto com seu orientador${dados.orientador_nome ? ` (${dados.orientador_nome})` : ''}.`, null],
                ['Preencher a FAA (autoavaliação) na área de fichas.', `${base}/aluno/dashboard?aba=fichas`],
            ],
            link: `${base}/aluno/dashboard?aba=fichas`,
            abertura: `Parabéns! Você cumpriu as ${Number(dados.carga_horaria)} horas de estágio, já validadas pelo supervisor.`,
        },
    ].filter((p) => p.email);

    return pessoas.map((p) => {
        const abertura = p.abertura || resumo;
        const html = `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;">
                <h2 style="color:#071d41;margin:0 0 8px;">${escaparHtml(p.assunto)}</h2>
                <p>Olá, ${escaparHtml(p.nome || '')}.</p>
                <p>${escaparHtml(abertura)}</p>
                <p style="margin-bottom:4px;"><strong>O que fazer agora:</strong></p>
                <ul style="margin-top:4px;padding-left:20px;">
                    ${p.tarefas.map(([texto, url]) => `<li style="margin-bottom:6px;">${escaparHtml(texto)}${url ? ` <a href="${escaparHtml(url)}" style="color:#1351b4;">Abrir</a>` : ''}</li>`).join('')}
                </ul>
                <p><a href="${escaparHtml(p.link)}" style="color:#1351b4;">Abrir no Controle de Estágio</a></p>
            </div>`;
        const text = [
            `Olá, ${p.nome || ''}.`, '', abertura, '', 'O que fazer agora:',
            ...p.tarefas.map(([texto, url]) => `- ${texto}${url ? ` ${url}` : ''}`),
            '', p.link,
        ].join('\n');
        return { papel: p.papel, para: { name: p.nome || '', address: p.email }, subject: p.assunto, html, text };
    });
}

// Reserva o aviso do estágio atual: só uma chamada consegue, e só enquanto o
// estágio está concluído, aberto e ainda sem aviso nesta versão.
async function reservar(alunoId) {
    const { rows } = await pool.query(`
        UPDATE alunos a SET aviso_conclusao_versao = a.versao_estagio
        FROM alunos anterior
        WHERE a.usuario_id = $1 AND anterior.usuario_id = a.usuario_id
          AND a.status = 'concluido' AND a.arquivado = false AND a.encerrado_em IS NULL
          AND a.aviso_conclusao_versao IS DISTINCT FROM a.versao_estagio
        RETURNING anterior.aviso_conclusao_versao AS anterior`, [alunoId]);
    return rows.length ? { anterior: rows[0].anterior } : null;
}

async function liberar(alunoId, anterior) {
    await pool.query('UPDATE alunos SET aviso_conclusao_versao = $2 WHERE usuario_id = $1', [alunoId, anterior]);
}

async function buscarDados(alunoId) {
    const { rows } = await pool.query(`
        SELECT a.usuario_id AS aluno_id, a.carga_horaria, a.empresa,
               u.nome AS aluno_nome, u.email AS aluno_email,
               o.nome AS orientador_nome, o.email AS orientador_email,
               s.nome AS supervisor_nome, s.email AS supervisor_email
        FROM alunos a
        JOIN usuarios u ON u.id = a.usuario_id
        LEFT JOIN usuarios o ON o.id = a.orientador_id AND o.ativo
        LEFT JOIN usuarios s ON s.id = a.supervisor_id AND s.ativo
        WHERE a.usuario_id = $1`, [alunoId]);
    return rows[0] || null;
}

// Envia o aviso se o estágio acabou de ficar com as horas cumpridas.
// Nunca lança erro: devolve { enviado: false } quando não há o que avisar e
// { enviado: true, ok, papeis } depois de tentar o envio. Se o envio falhar,
// a reserva é desfeita para que o próximo gatilho tente de novo.
async function avisarConclusaoDasHoras(alunoId) {
    let reserva = null;
    try {
        reserva = await reservar(alunoId);
        if (!reserva) return { enviado: false };
        const dados = await buscarDados(alunoId);
        const { transporte, remetente, urlAplicacao } = configurarEmail();
        const mensagens = montarMensagens(dados, urlAplicacao);
        let relogio;
        const limite = new Promise((_, rejeitar) => {
            relogio = setTimeout(() => rejeitar(new Error('Tempo esgotado ao enviar o e-mail.')), LIMITE_ENVIO_MS);
        });
        const envios = Promise.all(mensagens.map((m) => transporte.sendMail({
            from: remetente, to: m.para, subject: m.subject, html: m.html, text: m.text,
        })));
        const resultados = await Promise.race([limite, envios]).finally(() => clearTimeout(relogio));
        if (resultados.some((info) => info && info.rejected && info.rejected.length)) {
            throw new Error('Destinatário recusado pelo servidor de e-mail.');
        }
        return { enviado: true, ok: true, papeis: mensagens.map((m) => m.papel) };
    } catch (erro) {
        console.error('[aviso-conclusao] não foi possível enviar o aviso por e-mail:', erro.message, erro.stack);
        if (reserva) {
            try { await liberar(alunoId, reserva.anterior); } catch { /* o aviso fica pendente */ }
        }
        return { enviado: Boolean(reserva), ok: false, erro: erro.message };
    }
}

// Complemento para a mensagem de sucesso da tela que disparou o aviso.
function textoDoAviso(resultado) {
    if (!resultado || !resultado.enviado) return '';
    return resultado.ok
        ? ' Orientador, supervisor e estudante foram avisados por e-mail sobre as próximas etapas (relatório, FAC, FAPO e banca).'
        : ' Não foi possível enviar o aviso por e-mail ao orientador e ao supervisor; avise-os por outro meio.';
}

module.exports = { avisarConclusaoDasHoras, textoDoAviso, montarMensagens, usarConfiguracaoEmail };
