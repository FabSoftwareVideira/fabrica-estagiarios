// Relatório descritivo de estágio (ver db/migrations/037_relatorio_estagio.sql).
// Vale só o relatório do estágio atual: o versao_estagio dele tem de ser o do aluno.
const { pool } = require('../config/database');
const { SECOES_EMPRESA, SECOES_FINAIS, LIMITES } = require('../config/relatorio');
const { dataIsoValida } = require('../utils/datas');

// tudo menos o arquivo (que pode ter megabytes)
const CAMPOS = `aluno_id, versao_estagio, formato, situacao, dados, arquivo_nome, arquivo_tamanho, parecer,
    historico, enviado_em, avaliado_em, avaliado_por, criado_em, atualizado_em`;

async function buscar(alunoId, versao) {
    const { rows } = await pool.query(
        `SELECT ${CAMPOS} FROM relatorios WHERE aluno_id = $1 AND versao_estagio = $2`, [alunoId, versao]);
    return rows[0] || null;
}

async function buscarArquivo(alunoId, versao) {
    const { rows } = await pool.query(
        'SELECT arquivo, arquivo_nome FROM relatorios WHERE aluno_id = $1 AND versao_estagio = $2 AND arquivo IS NOT NULL',
        [alunoId, versao]);
    return rows[0] || null;
}

// ── Formulário do relatório escrito no sistema ─────────────────────────────
const texto = (valor, max) => (typeof valor === 'string' ? valor.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

function lerDados(body) {
    const lista = (campo) => [].concat(body[campo] ?? []);
    const nomes = lista('atividade_nome');
    const atividades = nomes.map((_, i) => ({
        nome: texto(nomes[i], LIMITES.atividade.nome),
        setor: texto(lista('atividade_setor')[i], LIMITES.atividade.setor),
        inicio: dataIsoValida(String(lista('atividade_inicio')[i] || '')) ? String(lista('atividade_inicio')[i]) : '',
        fim: dataIsoValida(String(lista('atividade_fim')[i] || '')) ? String(lista('atividade_fim')[i]) : '',
        horas: /^\d{1,4}([.,]\d{1,2})?$/.test(String(lista('atividade_horas')[i] || '').trim()) ? String(lista('atividade_horas')[i]).trim().replace(',', '.') : '',
        objetivo: texto(lista('atividade_objetivo')[i], LIMITES.atividade.objetivo),
        descricao: texto(lista('atividade_descricao')[i], LIMITES.atividade.descricao),
    })).filter((a) => Object.values(a).some(Boolean)).slice(0, LIMITES.atividades);
    return {
        area: texto(body.area, LIMITES.area),
        empresa: Object.fromEntries(SECOES_EMPRESA.map(([chave, , , max, campo, opcoes]) => {
            const valor = texto(body[`empresa_${chave}`], max);
            // nas opções, só vale uma das faixas oferecidas
            return [chave, campo === 'opcoes' && !opcoes.includes(valor) ? '' : valor];
        })),
        atividades,
        finais: Object.fromEntries(SECOES_FINAIS.map(([chave, , , max]) => [chave, texto(body[`final_${chave}`], max)])),
    };
}

// O que falta em cada etapa do relatório escrito para ele poder ir ao orientador.
function pendenciasPorEtapa(dados = {}) {
    const atividades = [];
    if (!dados.atividades?.length) atividades.push('ao menos uma atividade');
    (dados.atividades || []).forEach((a, i) => {
        const vazios = [['nome', 'nome'], ['setor', 'setor'], ['inicio', 'início'], ['fim', 'fim'], ['horas', 'total de horas'], ['objetivo', 'objetivo'], ['descricao', 'descrição']]
            .filter(([campo]) => !a[campo]).map(([, rotulo]) => rotulo);
        if (vazios.length) atividades.push(`atividade ${i + 1}: ${vazios.join(', ')}`);
        else if (a.fim < a.inicio) atividades.push(`atividade ${i + 1}: o fim é antes do início`);
    });
    return {
        estagio: dados.area ? [] : ['área/setor do estágio'],
        empresa: SECOES_EMPRESA.filter(([chave]) => !dados.empresa?.[chave]).map(([, titulo]) => titulo),
        atividades,
        consideracoes: SECOES_FINAIS.filter(([chave]) => !dados.finais?.[chave]).map(([, titulo]) => titulo),
    };
}

function pendenciasParaEnvio(dados) {
    return Object.values(pendenciasPorEtapa(dados)).flat();
}

// Junta ao rascunho só a parte do formulário de uma etapa.
const PARTES_DA_ETAPA = { estagio: ['area'], empresa: ['empresa'], atividades: ['atividades'], consideracoes: ['finais'] };
function mesclarEtapa(atuais, etapa, body) {
    const base = { area: '', empresa: {}, atividades: [], finais: {}, ...(atuais || {}) };
    const partes = PARTES_DA_ETAPA[etapa];
    if (!partes) return base;
    const lidos = lerDados(body);
    partes.forEach((parte) => { base[parte] = lidos[parte]; });
    return base;
}

// Grava o rascunho (relatório escrito). Só enquanto o relatório pode ser editado:
// rascunho, devolvido ou de um estágio anterior. Devolve null se estiver bloqueado.
async function salvarEscrito(alunoId, versao, dados) {
    const { rows } = await pool.query(`
        INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados)
        VALUES ($1, $2, 'escrito', 'rascunho', $3::jsonb)
        ON CONFLICT (aluno_id) DO UPDATE SET
            formato = 'escrito', dados = EXCLUDED.dados, atualizado_em = NOW(),
            situacao = CASE WHEN relatorios.versao_estagio <> EXCLUDED.versao_estagio THEN 'rascunho' ELSE relatorios.situacao END,
            versao_estagio = EXCLUDED.versao_estagio
        WHERE relatorios.situacao IN ('rascunho', 'devolvido') OR relatorios.versao_estagio <> EXCLUDED.versao_estagio
        RETURNING ${CAMPOS}`, [alunoId, versao, JSON.stringify(dados)]);
    return rows[0] || null;
}

// Guarda o PDF enviado pelo estudante (substitui o anterior).
async function salvarArquivo(alunoId, versao, arquivo, nome) {
    const { rows } = await pool.query(`
        INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, arquivo, arquivo_nome, arquivo_tamanho)
        VALUES ($1, $2, 'pdf', 'rascunho', $3, $4, $5)
        ON CONFLICT (aluno_id) DO UPDATE SET
            formato = 'pdf', arquivo = EXCLUDED.arquivo, arquivo_nome = EXCLUDED.arquivo_nome,
            arquivo_tamanho = EXCLUDED.arquivo_tamanho, atualizado_em = NOW(),
            situacao = CASE WHEN relatorios.versao_estagio <> EXCLUDED.versao_estagio THEN 'rascunho' ELSE relatorios.situacao END,
            dados = CASE WHEN relatorios.versao_estagio <> EXCLUDED.versao_estagio THEN '{}'::jsonb ELSE relatorios.dados END,
            versao_estagio = EXCLUDED.versao_estagio
        WHERE relatorios.situacao IN ('rascunho', 'devolvido') OR relatorios.versao_estagio <> EXCLUDED.versao_estagio
        RETURNING ${CAMPOS}`, [alunoId, versao, arquivo, nome, arquivo.length]);
    return rows[0] || null;
}

const evento = (nome, porNome, parecer = '') => JSON.stringify([{ evento: nome, em: new Date().toISOString(), por: porNome, parecer }]);

// Estudante envia ao orientador (rascunho ou devolvido → enviado).
async function enviar(alunoId, versao, porNome) {
    const { rows } = await pool.query(`
        UPDATE relatorios SET situacao = 'enviado', enviado_em = NOW(), atualizado_em = NOW(),
            historico = historico || $3::jsonb
        WHERE aluno_id = $1 AND versao_estagio = $2 AND situacao IN ('rascunho', 'devolvido')
          AND (formato = 'escrito' OR arquivo IS NOT NULL)
        RETURNING ${CAMPOS}`, [alunoId, versao, evento('enviado', porNome)]);
    return rows[0] || null;
}

// Orientador avalia (enviado → aprovado ou devolvido).
async function avaliar(alunoId, versao, { aprovado, parecer, orientadorId, orientadorNome }) {
    const situacao = aprovado ? 'aprovado' : 'devolvido';
    const { rows } = await pool.query(`
        UPDATE relatorios SET situacao = $3, parecer = $4, avaliado_em = NOW(), avaliado_por = $5, atualizado_em = NOW(),
            historico = historico || $6::jsonb
        WHERE aluno_id = $1 AND versao_estagio = $2 AND situacao = 'enviado'
        RETURNING ${CAMPOS}`, [alunoId, versao, situacao, parecer, orientadorId, evento(situacao, orientadorNome, parecer)]);
    return rows[0] || null;
}

module.exports = { buscar, buscarArquivo, lerDados, pendenciasPorEtapa, pendenciasParaEnvio, mesclarEtapa, salvarEscrito, salvarArquivo, enviar, avaliar };
