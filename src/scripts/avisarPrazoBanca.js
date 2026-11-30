// Aviso dos 30 dias sem banca: o estudante cumpriu as horas há 30 dias ou mais,
// o estágio não foi encerrado e não há banca marcada (agendada, remarcada ou
// realizada). Estudante e orientador recebem um e-mail lembrando o prazo de
// 60 dias para a apresentação. Um aviso por estágio (alunos.aviso_prazo_banca_versao).
//
// Roda junto do relatório semanal, a cada 15 minutos (serviço "relatorio-semanal").
const { pool } = require('../config/database');
const { obterConfiguracaoEmail, escaparHtml, rodapeEmailHtml, RODAPE_EMAIL_TEXTO } = require('../services/email');
const { formatarDataBr } = require('../utils/datas');
const { emailAtivo } = require('../models/configuracoesEmail');

const DIAS_AVISO = 30;
const PRAZO_BANCA_DIAS = 60;
const LIMITE_ENVIO_MS = 15000;

// Dias corridos desde o término e data-limite, no horário de Brasília.
const CAMPOS_PRAZO = `
    ((NOW() AT TIME ZONE 'America/Sao_Paulo')::date
        - (a.horas_cumpridas_em AT TIME ZONE 'America/Sao_Paulo')::date) AS dias_desde_termino,
    TO_CHAR((a.horas_cumpridas_em AT TIME ZONE 'America/Sao_Paulo')::date + ${PRAZO_BANCA_DIAS}, 'YYYY-MM-DD') AS prazo_banca`;

const SEM_BANCA = `NOT EXISTS (SELECT 1 FROM bancas b WHERE b.aluno_id = a.usuario_id
    AND b.situacao IN ('agendada', 'remarcada', 'realizada'))`;

async function listarCandidatos(banco = pool) {
    const { rows } = await banco.query(`
        SELECT a.usuario_id FROM alunos a
        WHERE a.status = 'concluido' AND a.arquivado = false AND a.encerrado_em IS NULL
          AND a.horas_cumpridas_em <= NOW() - INTERVAL '${DIAS_AVISO} days'
          AND a.aviso_prazo_banca_versao IS DISTINCT FROM a.versao_estagio
          AND ${SEM_BANCA}
        ORDER BY a.horas_cumpridas_em`);
    return rows.map((r) => r.usuario_id);
}

// Reserva o aviso (só uma execução consegue) e devolve os dados do e-mail.
async function reservar(alunoId, banco = pool) {
    const { rows } = await banco.query(`
        UPDATE alunos a SET aviso_prazo_banca_versao = a.versao_estagio
        FROM alunos anterior, usuarios u
        WHERE a.usuario_id = $1 AND anterior.usuario_id = a.usuario_id AND u.id = a.usuario_id
          AND a.status = 'concluido' AND a.arquivado = false AND a.encerrado_em IS NULL
          AND a.horas_cumpridas_em <= NOW() - INTERVAL '${DIAS_AVISO} days'
          AND a.aviso_prazo_banca_versao IS DISTINCT FROM a.versao_estagio
          AND ${SEM_BANCA}
        RETURNING anterior.aviso_prazo_banca_versao AS anterior, a.usuario_id AS aluno_id,
                  u.nome AS aluno_nome, u.email AS aluno_email, a.orientador_id, ${CAMPOS_PRAZO}`, [alunoId]);
    if (!rows.length) return null;
    const dados = rows[0];
    const { rows: orientadores } = await banco.query(
        'SELECT nome, email FROM usuarios WHERE id = $1 AND ativo', [dados.orientador_id]);
    return { ...dados, orientador_nome: orientadores[0]?.nome || null, orientador_email: orientadores[0]?.email || null };
}

function montarMensagens(d, urlAplicacao) {
    const dias = Number(d.dias_desde_termino);
    const prazo = formatarDataBr(d.prazo_banca);
    const restantes = PRAZO_BANCA_DIAS - dias;
    const situacao = restantes > 0
        ? `A apresentação à banca deve acontecer em até ${PRAZO_BANCA_DIAS} dias após o término, ou seja, até ${prazo} (faltam ${restantes} dias).`
        : `O prazo de ${PRAZO_BANCA_DIAS} dias para a apresentação à banca terminou em ${prazo}.`;
    const pessoas = [
        {
            nome: d.aluno_nome, email: d.aluno_email,
            assunto: 'Banca de estágio: combine a data com seu orientador',
            abertura: `Você terminou as horas do estágio há ${dias} dias e a banca ainda não foi marcada.`,
            pedido: 'Combine com seu orientador a data da apresentação e conclua o relatório final.',
            link: `${urlAplicacao}/aluno/dashboard?aba=fichas`,
        },
        {
            nome: d.orientador_nome, email: d.orientador_email,
            assunto: `Banca de estágio pendente: ${d.aluno_nome}`,
            abertura: `${d.aluno_nome} terminou as horas do estágio há ${dias} dias e a banca ainda não foi marcada.`,
            pedido: 'Agende a banca de avaliação no sistema e combine a apresentação com o estudante.',
            link: `${urlAplicacao}/professor/aluno/${d.aluno_id}/banca`,
        },
    ].filter((p) => p.email);

    return pessoas.map((p) => ({
        para: { name: p.nome || '', address: p.email },
        subject: p.assunto,
        text: [`Olá, ${p.nome || ''}.`, '', p.abertura, situacao, '', p.pedido, p.link].join('\n') + RODAPE_EMAIL_TEXTO,
        html: `
            <div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:560px;">
                <h2 style="color:#071d41;margin:0 0 8px;">${escaparHtml(p.assunto)}</h2>
                <p>Olá, ${escaparHtml(p.nome || '')}.</p>
                <p>${escaparHtml(p.abertura)}</p>
                <p><strong>${escaparHtml(situacao)}</strong></p>
                <p>${escaparHtml(p.pedido)}</p>
                <p><a href="${escaparHtml(p.link)}" style="color:#1351b4;">Abrir no Controle de Estágio</a></p>
                ${rodapeEmailHtml()}
            </div>`,
    }));
}

async function enviar(transporte, remetente, mensagens) {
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
}

async function executar({ banco = pool, configurarEmail = obterConfiguracaoEmail, logger = console } = {}) {
    const resultado = { enviados: 0, falhas: 0 };
    if (!await emailAtivo('prazo_banca', banco)) return { ...resultado, motivo: 'desativado' };
    const candidatos = await listarCandidatos(banco);
    if (!candidatos.length) return resultado;
    const { transporte, remetente, urlAplicacao } = configurarEmail();
    for (const alunoId of candidatos) {
        const dados = await reservar(alunoId, banco);
        if (!dados) continue;
        try {
            await enviar(transporte, remetente, montarMensagens(dados, urlAplicacao));
            resultado.enviados += 1;
        } catch (erro) {
            resultado.falhas += 1;
            logger.error(`[prazo-banca] falha ao avisar o estudante ${alunoId}:`, erro.message);
            // desfaz a reserva para tentar de novo na próxima execução
            await banco.query('UPDATE alunos SET aviso_prazo_banca_versao = $2 WHERE usuario_id = $1', [alunoId, dados.anterior]);
        }
    }
    if (resultado.enviados || resultado.falhas) {
        logger.log(`[prazo-banca] ${resultado.enviados} aviso(s) enviado(s), ${resultado.falhas} falha(s).`);
    }
    return resultado;
}

if (require.main === module) {
    executar().then((r) => { if (r.falhas) process.exitCode = 1; })
        .catch((erro) => { console.error('[prazo-banca]', erro.message); process.exitCode = 1; })
        .finally(() => pool.end());
}

module.exports = { executar, montarMensagens, DIAS_AVISO, PRAZO_BANCA_DIAS, CAMPOS_PRAZO };
