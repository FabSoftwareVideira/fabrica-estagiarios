// Resultados.
const { CURSOS } = require('../../config/cursos');
const { calcularAta, notaDaFaa, RESULTADOS, CRITERIOS_BANCA } = require('../../utils/ata');
const { mediaFac } = require('../../utils/fac');
const { cursoCurto, media, arred, semestreDe, intervaloDoPeriodo } = require('./base');

const FAIXAS_NOTA = [[0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10.01]];
const PERGUNTAS_FAA = [
    'A empresa ofereceu condições adequadas?',
    'O estágio atendeu às suas expectativas?',
    'O estágio contribuiu para sua formação profissional?',
    'Recomendaria este estágio para outro aluno?',
    'O curso técnico o capacitou adequadamente para o estágio?',
    'O orientador acompanhou adequadamente seu estágio?',
    'O supervisor acompanhou adequadamente seu estágio?',
];

// ── Resultados: notas, autoavaliação e concluintes ──────────────────────
async function abaResultados({ curso, periodo }, banco) {
    const intervalo = intervaloDoPeriodo(periodo);
    const { rows } = await banco.query(`
        SELECT a.usuario_id, a.curso, TO_CHAR(a.encerrado_em, 'YYYY-MM-DD') AS encerrado_em,
               fr.nota_fac, fr.nota_faa_manual, fr.banca, fr.resultado, fp.nota AS nota_fapo,
               fa.notas AS faa_notas, fa.respostas AS faa_respostas, fc.notas AS fac_notas
        FROM alunos a
        LEFT JOIN fares fr ON fr.aluno_id = a.usuario_id
        LEFT JOIN fapos fp ON fp.aluno_id = a.usuario_id
        LEFT JOIN faas fa ON fa.aluno_id = a.usuario_id
        LEFT JOIN facs fc ON fc.aluno_id = a.usuario_id
        WHERE a.encerrado_em IS NOT NULL AND ($1::text = '' OR a.curso = $1)
          AND ($2::date IS NULL OR a.encerrado_em >= $2::date) AND ($3::date IS NULL OR a.encerrado_em < $3::date)`,
    [curso || '', intervalo.inicio, intervalo.fim]);

    const avaliados = rows.map((r) => {
        const nota = (v) => (v === null || v === undefined ? null : Number(v));
        const fac = nota(r.nota_fac) ?? (r.fac_notas ? mediaFac(r.fac_notas) : null);
        const faa = r.faa_notas ? notaDaFaa({ notas: r.faa_notas }) : nota(r.nota_faa_manual);
        const ata = calcularAta({ fac, fapo: nota(r.nota_fapo), faa, banca: r.banca });
        const pesoBanca = CRITERIOS_BANCA.reduce((s, c) => s + c.peso, 0);
        const bancaMedia = ata.mediasBanca.every((m) => m !== null)
            ? CRITERIOS_BANCA.reduce((s, c, i) => s + ata.mediasBanca[i] * c.peso, 0) / pesoBanca : null;
        return { ...r, fac, fapo: nota(r.nota_fapo), faa, bancaMedia, final: r.resultado ? ata.final : null };
    });

    const porCurso = (curso ? [curso] : CURSOS).map((c) => {
        const grupo = avaliados.filter((a) => a.curso === c);
        const finais = grupo.map((a) => a.final).filter((n) => n !== null);
        return {
            curso: c, nome: cursoCurto(c), encerrados: grupo.length,
            medias: {
                final: arred(media(finais)), fac: arred(media(grupo.map((a) => a.fac))),
                fapo: arred(media(grupo.map((a) => a.fapo))), banca: arred(media(grupo.map((a) => a.bancaMedia))),
                faa: arred(media(grupo.map((a) => a.faa))),
            },
            faixas: FAIXAS_NOTA.map(([de, ate]) => ({
                rotulo: ate > 10 ? `${de}–10` : `${de}–${ate}`, n: finais.filter((n) => n >= de && n < ate).length,
            })),
            resultados: Object.entries(RESULTADOS).map(([chave, rotulo]) => ({ chave, rotulo, n: grupo.filter((a) => a.resultado === chave).length })),
        };
    });

    const faa = (curso ? [curso] : CURSOS).map((c) => {
        const respostas = avaliados.filter((a) => a.curso === c && Array.isArray(a.faa_respostas)).map((a) => a.faa_respostas);
        return {
            curso: c, nome: cursoCurto(c), total: respostas.length,
            perguntas: PERGUNTAS_FAA.map((pergunta, i) => {
                const conta = (valor) => respostas.filter((r) => r[i] === valor).length;
                const t = respostas.length || 1;
                const sim = conta('sim'); const mais = conta('mais_menos'); const nao = conta('nao');
                return { pergunta, sim, mais, nao, pSim: Math.round((sim / t) * 100), pMais: Math.round((mais / t) * 100), pNao: Math.round((nao / t) * 100) };
            }),
        };
    });

    const semestres = [...new Set(avaliados.map((a) => semestreDe(a.encerrado_em)))].sort();
    const concluintes = semestres.map((s) => ({
        semestre: s,
        porCurso: (curso ? [curso] : CURSOS).map((c) => ({ nome: cursoCurto(c), n: avaliados.filter((a) => a.curso === c && semestreDe(a.encerrado_em) === s).length })),
    }));
    concluintes.forEach((s) => { s.total = s.porCurso.reduce((t, c) => t + c.n, 0); });
    return { porCurso, faa, concluintes, maxConcluintes: Math.max(1, ...concluintes.map((s) => s.total)) };
}

module.exports = {
    abaResultados, PERGUNTAS_FAA,
};
