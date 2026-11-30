// Indicadores do setor de estágios (tela "Indicadores", separada do
// Acompanhamento). Cada aba calcula só os próprios dados.
//
// Filtros: curso (opcional) e período ('' = todos, 'AAAA' = ano, 'AAAA.1' =
// jan–jun, 'AAAA.2' = jul–dez). As visões do momento (hoje, filas, prazos,
// projeções) mostram a situação atual e não usam o período.
const { pool } = require('../config/database');
const { CURSOS } = require('../config/cursos');
const { estagioStatus } = require('../config/status');
const { JOIN_DESLIGAMENTO, CAMPOS_DESLIGAMENTO } = require('./alunos');
const { calcularAta, notaDaFaa, RESULTADOS, CRITERIOS_BANCA } = require('../utils/ata');
const { mediaFac } = require('../utils/fac');

const PRAZO_BANCA_DIAS = 60;
const DIAS_VALIDACAO_ATRASADA = 7;
const SEMANAS_RITMO = 4;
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
const ABAS = [
    ['hoje', 'Hoje'], ['fluxo', 'Fluxo'], ['ritmo', 'Ritmo das horas'],
    ['supervisao', 'Supervisão'], ['empresas', 'Empresas'], ['resultados', 'Resultados'],
];

const cursoCurto = (curso) => (curso
    ? curso.replace(/^Curso Técnico (de|em) /, '').replace(/ Integrado ao Ensino Médio$/, '')
    : 'Curso não informado');
const media = (valores) => {
    const v = valores.filter((n) => n !== null && n !== undefined && Number.isFinite(Number(n))).map(Number);
    return v.length ? v.reduce((s, n) => s + n, 0) / v.length : null;
};
const arred = (n, casas = 1) => (n === null || n === undefined ? null : Math.round(n * 10 ** casas) / 10 ** casas);
const diasEntre = (de, ate) => Math.round((new Date(`${ate}T12:00:00Z`) - new Date(`${de}T12:00:00Z`)) / 86400000);
const somarDias = (data, dias) => {
    const d = new Date(`${data}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
};
const semestreDe = (data) => `${data.slice(0, 4)}.${Number(data.slice(5, 7)) <= 6 ? 1 : 2}`;

// Período escolhido como intervalo [inicio, fim) de datas; null = sem limite.
function intervaloDoPeriodo(periodo) {
    const ano = /^(\d{4})(?:\.([12]))?$/.exec(String(periodo || ''));
    if (!ano) return { inicio: null, fim: null };
    const a = Number(ano[1]);
    if (!ano[2]) return { inicio: `${a}-01-01`, fim: `${a + 1}-01-01` };
    return ano[2] === '1' ? { inicio: `${a}-01-01`, fim: `${a}-07-01` } : { inicio: `${a}-07-01`, fim: `${a + 1}-01-01` };
}
const noPeriodo = (data, { inicio, fim }) => Boolean(data) && (!inicio || data >= inicio) && (!fim || data < fim);

// Fim do período letivo seguinte (30/06 ou 20/12), para a projeção de término.
function fimDoPeriodoLetivo(hoje) {
    const ano = hoje.slice(0, 4);
    if (hoje <= `${ano}-06-30`) return `${ano}-06-30`;
    if (hoje <= `${ano}-12-20`) return `${ano}-12-20`;
    return `${Number(ano) + 1}-06-30`;
}

async function hojeNoBrasil(banco) {
    const { rows } = await banco.query("SELECT TO_CHAR((NOW() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS hoje");
    return rows[0].hoje;
}

const DATA = (expr) => `TO_CHAR((${expr} AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD')`;

// Uma linha por estudante (inclusive arquivados) com tudo o que as abas usam.
async function listarBase(curso, banco) {
    const { rows } = await banco.query(`
        SELECT a.usuario_id, u.nome, u.ativo, a.curso, a.status, a.arquivado, a.empresa, a.carga_horaria,
               a.orientador_id, ori.nome AS orientador_nome, a.supervisor_id, sup.nome AS supervisor_nome,
               TO_CHAR(a.criado_em, 'YYYY-MM-DD') AS criado_em,
               TO_CHAR(a.encerrado_em, 'YYYY-MM-DD') AS encerrado_em,
               ${DATA('a.horas_cumpridas_em')} AS horas_cumpridas_em,
               FLOOR(EXTRACT(EPOCH FROM (NOW() - a.relatorio_atualizado_em)) / 86400)::int AS dias_sem_registro,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'validada' AND contabilizar), 0)::float AS horas_validadas,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao = 'pendente' AND desligamento_id IS NULL), 0)::float AS horas_pendentes,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE aluno_id = a.usuario_id AND status_validacao <> 'invalidada'
                   AND desligamento_id IS NULL AND data >= CURRENT_DATE - ${SEMANAS_RITMO * 7}), 0)::float AS horas_recentes,
               (SELECT TO_CHAR(MIN(data), 'YYYY-MM-DD') FROM atividades WHERE aluno_id = a.usuario_id
                   AND status_validacao <> 'invalidada' AND (desligamento_id IS NULL OR contabilizar)) AS primeira_atividade,
               (SELECT TO_CHAR(MAX(data), 'YYYY-MM-DD') FROM atividades WHERE aluno_id = a.usuario_id AND desligamento_id IS NULL) AS ultima_atividade,
               b.situacao AS banca_situacao, TO_CHAR(b.data, 'YYYY-MM-DD') AS banca_data,
               TO_CHAR(l.enviado_em, 'YYYY-MM-DD') AS ultimo_lembrete,
               ${CAMPOS_DESLIGAMENTO}
        FROM alunos a
        JOIN usuarios u ON u.id = a.usuario_id
        LEFT JOIN usuarios ori ON ori.id = a.orientador_id
        LEFT JOIN usuarios sup ON sup.id = a.supervisor_id
        LEFT JOIN bancas b ON b.aluno_id = a.usuario_id
        LEFT JOIN lembretes_atividades l ON l.aluno_id = a.usuario_id
        ${JOIN_DESLIGAMENTO}
        WHERE ($1::text = '' OR a.curso = $1)
        ORDER BY u.nome`, [curso || '']);
    return rows.map((r) => ({ ...r, etapa: estagioStatus(r).chave, cursoCurto: cursoCurto(r.curso) }));
}

const ativos = (base) => base.filter((a) => a.ativo && !a.arquivado);
const aguardandoBanca = (a) => a.status === 'concluido' && !a.encerrado_em && !a.arquivado && a.ativo && a.banca_situacao !== 'realizada';

// Prazo de 60 dias para a banca, contado do término das horas.
function situacaoPrazo(a, hoje) {
    if (!a.horas_cumpridas_em) return null;
    const dias = diasEntre(a.horas_cumpridas_em, hoje);
    return { dias, restantes: PRAZO_BANCA_DIAS - dias, faixa: dias <= 30 ? '0-30' : (dias <= PRAZO_BANCA_DIAS ? '31-60' : 'vencido') };
}

// ── Supervisão: fila de validação por supervisor ────────────────────────
async function filaDeValidacao(curso, banco) {
    const { rows } = await banco.query(`
        SELECT s.id, s.nome, COUNT(at.id)::int AS atividades, COALESCE(SUM(at.horas), 0)::float AS horas,
               COUNT(DISTINCT a.usuario_id)::int AS estudantes,
               FLOOR(EXTRACT(EPOCH FROM (NOW() - MIN(at.criado_em))) / 86400)::int AS dias_mais_antiga
        FROM atividades at
        JOIN alunos a ON a.usuario_id = at.aluno_id
        JOIN usuarios s ON s.id = a.supervisor_id
        WHERE at.status_validacao = 'pendente' AND at.desligamento_id IS NULL
          AND NOT a.arquivado AND a.encerrado_em IS NULL
          AND ($1::text = '' OR a.curso = $1)
        GROUP BY s.id, s.nome
        ORDER BY dias_mais_antiga DESC, s.nome`, [curso || '']);
    return rows;
}

async function abaHoje({ curso }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const base = ativos(await listarBase(curso, banco));
    const { rows: bancas } = await banco.query(`
        SELECT b.aluno_id, u.nome, TO_CHAR(b.data, 'YYYY-MM-DD') AS data, TO_CHAR(b.hora_inicio, 'HH24:MI') AS hora,
               b.sala, o.nome AS orientador_nome
        FROM bancas b JOIN alunos a ON a.usuario_id = b.aluno_id JOIN usuarios u ON u.id = b.aluno_id
        JOIN usuarios o ON o.id = b.orientador_id
        WHERE b.situacao IN ('agendada', 'remarcada') AND b.data BETWEEN $2::date AND $2::date + 7
          AND ($1::text = '' OR a.curso = $1)
        ORDER BY b.data, b.hora_inicio`, [curso || '', hoje]);
    const prazos = base.filter(aguardandoBanca).map((a) => ({ ...a, prazo: situacaoPrazo(a, hoje) }))
        .filter((a) => a.prazo && a.prazo.dias >= 45).sort((x, y) => y.prazo.dias - x.prazo.dias);
    const fila = await filaDeValidacao(curso, banco);
    return {
        hoje,
        cadastros: base.filter((a) => a.etapa === 'lista_espera'),
        bancas,
        prazosVencendo: prazos.filter((a) => a.prazo.restantes >= 0),
        prazosVencidos: prazos.filter((a) => a.prazo.restantes < 0),
        supervisoresAtrasados: fila.filter((s) => s.dias_mais_antiga > DIAS_VALIDACAO_ATRASADA),
    };
}

// ── Fluxo: funil, tempo em cada etapa e prazo da banca ──────────────────
const ETAPAS_FUNIL = [
    ['cadastro', 'Cadastro', () => true],
    ['andamento', 'Estágio iniciado', (a) => a.status !== 'lista_espera' || Boolean(a.primeira_atividade) || Boolean(a.encerrado_em)],
    ['horas', 'Horas cumpridas', (a) => Boolean(a.horas_cumpridas_em) || Boolean(a.encerrado_em)],
    ['banca_marcada', 'Banca marcada', (a) => ['agendada', 'remarcada', 'realizada'].includes(a.banca_situacao) || Boolean(a.encerrado_em)],
    ['banca_realizada', 'Banca realizada', (a) => a.banca_situacao === 'realizada' || Boolean(a.encerrado_em)],
    ['encerrado', 'Encerrado', (a) => Boolean(a.encerrado_em)],
];

function funil(estudantes) {
    const total = estudantes.length;
    return ETAPAS_FUNIL.map(([chave, rotulo, passou]) => {
        const n = estudantes.filter(passou).length;
        return { chave, rotulo, n, percentual: total ? Math.round((n / total) * 100) : 0 };
    });
}

async function abaFluxo({ curso, periodo }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const intervalo = intervaloDoPeriodo(periodo);
    const base = (await listarBase(curso, banco)).filter((a) => a.ativo);
    const doPeriodo = base.filter((a) => !intervalo.inicio || noPeriodo(a.criado_em, intervalo));
    const cursos = (curso ? [curso] : CURSOS).map((c) => ({ curso: c, nome: cursoCurto(c), etapas: funil(doPeriodo.filter((a) => a.curso === c)) }));

    // tempo médio de cada etapa, entre quem cumpriu as horas no período
    const tempos = (curso ? [curso] : CURSOS).map((c) => {
        const grupo = base.filter((a) => a.curso === c && a.horas_cumpridas_em && (!intervalo.inicio || noPeriodo(a.horas_cumpridas_em, intervalo)));
        const inicioHoras = grupo.filter((a) => a.primeira_atividade).map((a) => diasEntre(a.primeira_atividade, a.horas_cumpridas_em));
        const horasBanca = grupo.filter((a) => a.banca_situacao === 'realizada' && a.banca_data).map((a) => diasEntre(a.horas_cumpridas_em, a.banca_data));
        const bancaEncerramento = grupo.filter((a) => a.encerrado_em && a.banca_data && a.banca_situacao === 'realizada').map((a) => diasEntre(a.banca_data, a.encerrado_em));
        return {
            curso: c, nome: cursoCurto(c), estudantes: grupo.length,
            etapas: [
                { rotulo: 'Início → horas cumpridas', dias: arred(media(inicioHoras), 0), n: inicioHoras.length },
                { rotulo: 'Horas cumpridas → banca', dias: arred(media(horasBanca), 0), n: horasBanca.length },
                { rotulo: 'Banca → encerramento', dias: arred(media(bancaEncerramento), 0), n: bancaEncerramento.length },
            ],
        };
    });

    const prazo = base.filter((a) => !a.arquivado && aguardandoBanca(a)).map((a) => ({ ...a, prazo: situacaoPrazo(a, hoje) }))
        .filter((a) => a.prazo).sort((x, y) => y.prazo.dias - x.prazo.dias);
    const faixas = [['0-30', 'Até 30 dias'], ['31-60', '31 a 60 dias'], ['vencido', 'Prazo vencido']]
        .map(([chave, rotulo]) => ({ chave, rotulo, estudantes: prazo.filter((a) => a.prazo.faixa === chave) }));
    return { funilGeral: funil(doPeriodo), cursos, tempos, faixas };
}

// ── Ritmo: projeção de término, mapa de calor e quem está sem registrar ──
async function abaRitmo({ curso, periodo }, banco) {
    const hoje = await hojeNoBrasil(banco);
    const fimLetivo = fimDoPeriodoLetivo(hoje);
    const base = ativos(await listarBase(curso, banco));
    const andamento = base.filter((a) => a.etapa === 'em_andamento');

    const projecao = andamento.map((a) => {
        const registradas = a.horas_validadas + a.horas_pendentes;
        const restante = Math.max(0, a.carga_horaria - registradas);
        const ritmo = a.horas_recentes / SEMANAS_RITMO; // horas por semana
        const previsao = ritmo > 0 ? somarDias(hoje, Math.ceil((restante / ritmo) * 7)) : null;
        return {
            ...a, registradas, restante, ritmo: arred(ritmo, 1), previsao,
            alerta: !previsao ? 'sem_ritmo' : (previsao > fimLetivo ? 'atrasa' : null),
        };
    }).sort((x, y) => (x.alerta === 'sem_ritmo' ? -1 : 0) - (y.alerta === 'sem_ritmo' ? -1 : 0)
        || String(y.previsao || '').localeCompare(String(x.previsao || '')));

    // mapa de calor: horas registradas por dia (até 53 semanas)
    const intervalo = intervaloDoPeriodo(periodo);
    const fimMapa = intervalo.fim && intervalo.fim <= hoje ? somarDias(intervalo.fim, -1) : hoje;
    const inicioMapa = intervalo.inicio && intervalo.inicio > somarDias(fimMapa, -370) ? intervalo.inicio : somarDias(fimMapa, -364);
    const { rows: dias } = await banco.query(`
        SELECT TO_CHAR(at.data, 'YYYY-MM-DD') AS data, SUM(at.horas)::float AS horas, COUNT(DISTINCT at.aluno_id)::int AS estudantes
        FROM atividades at JOIN alunos a ON a.usuario_id = at.aluno_id
        WHERE at.status_validacao <> 'invalidada' AND at.data BETWEEN $2::date AND $3::date
          AND ($1::text = '' OR a.curso = $1)
        GROUP BY at.data`, [curso || '', inicioMapa, fimMapa]);
    const porDia = Object.fromEntries(dias.map((d) => [d.data, d]));
    const maximo = Math.max(1, ...dias.map((d) => d.horas));
    // começa no domingo da semana do início, para alinhar as colunas
    const primeiro = new Date(`${inicioMapa}T12:00:00Z`);
    const inicioGrade = somarDias(inicioMapa, -primeiro.getUTCDay());
    const semanas = [];
    for (let d = inicioGrade, i = 0; d <= fimMapa; d = somarDias(d, 1), i += 1) {
        if (i % 7 === 0) semanas.push([]);
        const registro = porDia[d];
        semanas[semanas.length - 1].push({
            data: d, fora: d < inicioMapa, horas: registro ? registro.horas : 0, estudantes: registro ? registro.estudantes : 0,
            nivel: registro ? Math.min(4, Math.ceil((registro.horas / maximo) * 4)) : 0,
        });
    }

    const semRegistro = andamento.filter((a) => a.dias_sem_registro > 0)
        .sort((x, y) => y.dias_sem_registro - x.dias_sem_registro);
    return { hoje, fimLetivo, projecao, mapa: { semanas, inicio: inicioMapa, fim: fimMapa, totalHoras: dias.reduce((s, d) => s + d.horas, 0) }, semRegistro };
}

// ── Supervisão: fila, tempo de resposta e carga de cada responsável ─────
async function abaSupervisao({ curso, periodo }, banco) {
    const intervalo = intervaloDoPeriodo(periodo);
    const fila = await filaDeValidacao(curso, banco);
    const respostaSql = (grupo, rotulo, agrupar) => banco.query(`
        SELECT ${grupo} AS chave, ${rotulo} AS nome, COUNT(*)::int AS avaliadas,
               ROUND(AVG(EXTRACT(EPOCH FROM (at.avaliado_em - at.criado_em)) / 86400)::numeric, 1)::float AS dias_medios,
               ROUND(MAX(EXTRACT(EPOCH FROM (at.avaliado_em - at.criado_em)) / 86400)::numeric, 0)::float AS dias_maximo
        FROM atividades at
        JOIN alunos a ON a.usuario_id = at.aluno_id
        LEFT JOIN usuarios s ON s.id = at.avaliado_por
        LEFT JOIN desligamentos d ON d.id = at.desligamento_id
        WHERE at.status_validacao IN ('validada', 'invalidada') AND at.avaliado_em IS NOT NULL
          AND ($1::text = '' OR a.curso = $1)
          AND ($2::date IS NULL OR at.avaliado_em >= $2::date) AND ($3::date IS NULL OR at.avaliado_em < $3::date)
        GROUP BY ${agrupar} HAVING ${grupo} IS NOT NULL
        ORDER BY dias_medios DESC`, [curso || '', intervalo.inicio, intervalo.fim]);
    const [{ rows: porSupervisor }, { rows: porEmpresa }] = await Promise.all([
        respostaSql('at.avaliado_por::text', 's.nome', '1, 2'),
        respostaSql("LOWER(TRIM(COALESCE(d.empresa, a.empresa)))", 'MIN(COALESCE(d.empresa, a.empresa))', '1'),
    ]);

    const base = ativos(await listarBase(curso, banco)).filter((a) => !a.encerrado_em);
    const carga = new Map();
    const somar = (id, nome, papel, etapa) => {
        if (!id) return;
        if (!carga.has(id)) carga.set(id, { id, nome, orientandos: 0, supervisionados: 0, andamento: 0, aguardandoBanca: 0 });
        const c = carga.get(id);
        c[papel] += 1;
        if (etapa === 'em_andamento') c.andamento += 1;
        if (etapa === 'aguardando_banca') c.aguardandoBanca += 1;
    };
    base.filter((a) => ['em_andamento', 'aguardando_banca'].includes(a.etapa)).forEach((a) => {
        somar(a.orientador_id, a.orientador_nome, 'orientandos', a.etapa);
        somar(a.supervisor_id, a.supervisor_nome, 'supervisionados', a.etapa);
    });
    const responsaveis = [...carga.values()].sort((x, y) => (y.orientandos + y.supervisionados) - (x.orientandos + x.supervisionados) || x.nome.localeCompare(y.nome, 'pt-BR'));
    return { fila, porSupervisor, porEmpresa, responsaveis, maxCarga: Math.max(1, ...responsaveis.map((r) => r.orientandos + r.supervisionados)) };
}

// ── Empresas: ranking e desligamentos ──────────────────────────────────
async function abaEmpresas({ curso, periodo }, banco) {
    const intervalo = intervaloDoPeriodo(periodo);
    const chave = (nome) => String(nome || '').trim().toLowerCase();
    const base = (await listarBase(curso, banco)).filter((a) => a.empresa && (!intervalo.inicio || noPeriodo(a.primeira_atividade || a.criado_em, intervalo)));
    const { rows: desligamentos } = await banco.query(`
        SELECT d.id, d.aluno_id, u.nome, a.curso, d.empresa, d.motivo, TO_CHAR(d.desligado_em, 'YYYY-MM-DD') AS desligado_em,
               a.carga_horaria,
               COALESCE((SELECT SUM(horas) FROM atividades WHERE desligamento_id = d.id AND status_validacao = 'validada'), 0)::float AS horas_validadas
        FROM desligamentos d JOIN alunos a ON a.usuario_id = d.aluno_id JOIN usuarios u ON u.id = d.aluno_id
        WHERE d.revertido_em IS NULL AND ($1::text = '' OR a.curso = $1)
          AND ($2::date IS NULL OR d.desligado_em >= $2::date) AND ($3::date IS NULL OR d.desligado_em < $3::date)
        ORDER BY d.desligado_em DESC`, [curso || '', intervalo.inicio, intervalo.fim]);
    const { rows: facs } = await banco.query(`
        SELECT f.empresa, f.notas FROM facs f JOIN alunos a ON a.usuario_id = f.aluno_id
        WHERE ($1::text = '' OR a.curso = $1)`, [curso || '']);

    const empresas = new Map();
    const empresa = (nome) => {
        const k = chave(nome);
        if (!empresas.has(k)) empresas.set(k, { nome: String(nome).trim(), estagiarios: 0, porCurso: {}, notasFac: [], desligamentos: 0 });
        return empresas.get(k);
    };
    base.forEach((a) => {
        const e = empresa(a.empresa);
        e.estagiarios += 1;
        e.porCurso[a.cursoCurto] = (e.porCurso[a.cursoCurto] || 0) + 1;
    });
    desligamentos.forEach((d) => { empresa(d.empresa).desligamentos += 1; });
    facs.forEach((f) => { if (empresas.has(chave(f.empresa))) empresas.get(chave(f.empresa)).notasFac.push(mediaFac(f.notas)); });

    const ranking = [...empresas.values()].map((e) => ({
        ...e,
        mediaFac: arred(media(e.notasFac), 1),
        taxaDesligamento: e.estagiarios + e.desligamentos ? Math.round((e.desligamentos / (e.estagiarios + e.desligamentos)) * 100) : 0,
    })).sort((x, y) => y.estagiarios - x.estagiarios || x.nome.localeCompare(y.nome, 'pt-BR'));

    return {
        ranking,
        maxEstagiarios: Math.max(1, ...ranking.map((e) => e.estagiarios)),
        desligamentos: desligamentos.map((d) => ({
            ...d, cursoCurto: cursoCurto(d.curso),
            percentualHoras: d.carga_horaria ? Math.min(100, Math.round((d.horas_validadas / d.carga_horaria) * 100)) : 0,
        })),
    };
}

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

const CARREGADORES = { hoje: abaHoje, fluxo: abaFluxo, ritmo: abaRitmo, supervisao: abaSupervisao, empresas: abaEmpresas, resultados: abaResultados };

async function carregar(aba, filtros, banco = pool) {
    return CARREGADORES[aba](filtros, banco);
}

// Anos com atividades registradas, para o filtro de período.
async function periodosDisponiveis(banco = pool) {
    const { rows } = await banco.query(`
        SELECT DISTINCT EXTRACT(YEAR FROM data)::int AS ano FROM atividades
        UNION SELECT EXTRACT(YEAR FROM NOW())::int ORDER BY ano DESC`);
    return rows.flatMap(({ ano }) => [
        { valor: String(ano), rotulo: String(ano) },
        { valor: `${ano}.2`, rotulo: `${ano} · 2º semestre` },
        { valor: `${ano}.1`, rotulo: `${ano} · 1º semestre` },
    ]);
}

// ── Exportação: cada tabela da tela vira uma planilha ────────────────────
const num = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
const TABELAS = {
    'hoje-cadastros': { aba: 'hoje', titulo: 'Cadastros aguardando aprovação', montar: (d) => [['Estudante', 'Curso', 'Cadastro'], ...d.cadastros.map((a) => [a.nome, a.cursoCurto, a.criado_em])] },
    'hoje-bancas': { aba: 'hoje', titulo: 'Bancas da semana', montar: (d) => [['Estudante', 'Data', 'Hora', 'Sala', 'Orientador'], ...d.bancas.map((b) => [b.nome, b.data, b.hora, b.sala, b.orientador_nome])] },
    funil: { aba: 'fluxo', titulo: 'Funil do estágio', montar: (d) => [['Curso', ...ETAPAS_FUNIL.map((e) => e[1])], ...d.cursos.map((c) => [c.nome, ...c.etapas.map((e) => e.n)]), ['Total', ...d.funilGeral.map((e) => e.n)]] },
    tempos: { aba: 'fluxo', titulo: 'Tempo médio em cada etapa (dias)', montar: (d) => [['Curso', 'Estudantes', ...d.tempos[0].etapas.map((e) => e.rotulo)], ...d.tempos.map((t) => [t.nome, t.estudantes, ...t.etapas.map((e) => num(e.dias))])] },
    'prazo-banca': { aba: 'fluxo', titulo: 'Prazo da banca', montar: (d) => [['Estudante', 'Curso', 'Dias desde o término', 'Situação'], ...d.faixas.flatMap((f) => f.estudantes.map((a) => [a.nome, a.cursoCurto, a.prazo.dias, f.rotulo]))] },
    projecao: { aba: 'ritmo', titulo: 'Projeção de término', montar: (d) => [['Estudante', 'Curso', 'Horas registradas', 'Carga', 'Ritmo (h/semana)', 'Previsão de término', 'Alerta'], ...d.projecao.map((a) => [a.nome, a.cursoCurto, num(a.registradas), a.carga_horaria, num(a.ritmo), a.previsao || '', a.alerta === 'sem_ritmo' ? 'Sem registros recentes' : (a.alerta === 'atrasa' ? 'Termina depois do período letivo' : '')])] },
    'sem-registro': { aba: 'ritmo', titulo: 'Estudantes sem registrar', montar: (d) => [['Estudante', 'Curso', 'Dias sem registro', 'Última atividade', 'Último lembrete'], ...d.semRegistro.map((a) => [a.nome, a.cursoCurto, a.dias_sem_registro, a.ultima_atividade || '', a.ultimo_lembrete || ''])] },
    'fila-validacao': { aba: 'supervisao', titulo: 'Fila de validação por supervisor', montar: (d) => [['Supervisor', 'Estudantes', 'Atividades pendentes', 'Horas pendentes', 'Dias da mais antiga'], ...d.fila.map((s) => [s.nome, s.estudantes, s.atividades, num(s.horas), s.dias_mais_antiga])] },
    'resposta-supervisor': { aba: 'supervisao', titulo: 'Tempo de resposta por supervisor', montar: (d) => [['Supervisor', 'Atividades avaliadas', 'Dias em média', 'Maior espera (dias)'], ...d.porSupervisor.map((s) => [s.nome, s.avaliadas, num(s.dias_medios), num(s.dias_maximo)])] },
    'resposta-empresa': { aba: 'supervisao', titulo: 'Tempo de resposta por empresa', montar: (d) => [['Empresa', 'Atividades avaliadas', 'Dias em média', 'Maior espera (dias)'], ...d.porEmpresa.map((s) => [s.nome, s.avaliadas, num(s.dias_medios), num(s.dias_maximo)])] },
    carga: { aba: 'supervisao', titulo: 'Carga por orientador e supervisor', montar: (d) => [['Nome', 'Orientandos', 'Supervisionados', 'Em andamento', 'Aguardando banca'], ...d.responsaveis.map((r) => [r.nome, r.orientandos, r.supervisionados, r.andamento, r.aguardandoBanca])] },
    empresas: { aba: 'empresas', titulo: 'Empresas concedentes', montar: (d) => [['Empresa', 'Estagiários', 'Por curso', 'Média da FAC', 'Desligamentos', 'Taxa de desligamento (%)'], ...d.ranking.map((e) => [e.nome, e.estagiarios, Object.entries(e.porCurso).map(([c, n]) => `${c}: ${n}`).join('; '), num(e.mediaFac), e.desligamentos, e.taxaDesligamento])] },
    desligamentos: { aba: 'empresas', titulo: 'Desligamentos', montar: (d) => [['Estudante', 'Curso', 'Empresa', 'Data', 'Horas cumpridas (%)', 'Motivo'], ...d.desligamentos.map((x) => [x.nome, x.cursoCurto, x.empresa, x.desligado_em, x.percentualHoras, x.motivo || ''])] },
    notas: { aba: 'resultados', titulo: 'Notas por curso', montar: (d) => [['Curso', 'Encerrados', 'Média final', 'FAC', 'FAPO', 'Banca', 'FAA', ...Object.values(RESULTADOS)], ...d.porCurso.map((c) => [c.nome, c.encerrados, num(c.medias.final), num(c.medias.fac), num(c.medias.fapo), num(c.medias.banca), num(c.medias.faa), ...c.resultados.map((r) => r.n)])] },
    faa: { aba: 'resultados', titulo: 'Autoavaliação (FAA)', montar: (d) => [['Curso', 'Pergunta', 'Sim', 'Mais ou menos', 'Não'], ...d.faa.flatMap((c) => c.perguntas.map((p) => [c.nome, p.pergunta, p.sim, p.mais, p.nao]))] },
    concluintes: { aba: 'resultados', titulo: 'Concluintes por semestre', montar: (d) => [['Semestre', ...(d.concluintes[0] ? d.concluintes[0].porCurso.map((c) => c.nome) : []), 'Total'], ...d.concluintes.map((s) => [s.semestre, ...s.porCurso.map((c) => c.n), s.total])] },
};

module.exports = {
    ABAS, TABELAS, PERGUNTAS_FAA, PRAZO_BANCA_DIAS, carregar, periodosDisponiveis, intervaloDoPeriodo, fimDoPeriodoLetivo, cursoCurto,
};
