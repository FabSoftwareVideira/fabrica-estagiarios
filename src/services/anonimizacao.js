// Troca os dados pessoais de um backup de produção por dados de teste, quando ele
// é restaurado na homologação. O SQL entra na mesma transação da restauração: se
// falhar, nada muda, e os dados reais nunca ficam gravados no banco de teste.
//
// Professores e servidores do campus (@ifc.edu.br) mantêm nome e e-mail, para
// continuarem entrando com a própria conta. Estudantes, supervisores externos,
// concedentes, documentos e textos livres são trocados.
//
// Coluna nova de texto, JSON ou arquivo: acrescente em REGRAS ou em MANTIDAS
// (tests/homologacao.test.js falha enquanto ela não estiver em uma das duas).
const { DOMINIO_PROFESSOR } = require('../config/constants');

const DO_CAMPUS = `(tipo = 'professor' AND LOWER(email) LIKE '%${DOMINIO_PROFESSOR}')`;
// só troca o que estava preenchido
const trocar = (coluna, texto = "'Texto de teste'") => `CASE WHEN ${coluna} IS NOT NULL THEN ${texto} END`;
const json = (coluna) => `pg_temp.anonimizar(${coluna}::jsonb)`;
const PDF_DE_TESTE = "convert_to(E'%PDF-1.4\\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj "
    + "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj trailer<</Root 1 0 R>>\\n%%EOF', 'UTF8')";
const CAMPOS_DO_RASCUNHO = "'{nome,email,matricula,supervisor_cpf,atividades_previstas}'::text[]";

const rascunhoAnonimo = `(dados - ${CAMPOS_DO_RASCUNHO}) #- '{ficha,dadosPessoais}'`;

const REGRAS = {
    usuarios: {
        nome: `CASE WHEN ${DO_CAMPUS} THEN nome WHEN tipo = 'aluno' THEN 'Estudante ' || id ELSE 'Supervisor externo ' || id END`,
        email: `CASE WHEN ${DO_CAMPUS} THEN email ELSE 'pessoa' || id || '@exemplo.test' END`,
        google_id: `CASE WHEN ${DO_CAMPUS} THEN google_id END`,
        github_id: 'NULL', // só em backups antigos
        avatar_url: 'NULL',
    },
    alunos: {
        ficha_cadastro: json("(ficha_cadastro - 'dadosPessoais')"),
        matricula: trocar('matricula', "'9' || LPAD(usuario_id::text, 9, '0')"),
        empresa: trocar('empresa', "'Empresa de teste'"),
        atividades_previstas: trocar('atividades_previstas', "'Atividades previstas de teste, sem dados reais.'"),
        ata_sipac_referencia: trocar('ata_sipac_referencia', "'TESTE'"),
        ata_publicada_referencia: trocar('ata_publicada_referencia', "'TESTE'"),
    },
    atividades: { descricao: trocar('descricao', "'Atividade de teste'") },
    bancas: { link_reuniao: trocar('link_reuniao', "'https://exemplo.test/reuniao'"), observacoes: trocar('observacoes') },
    concedentes: { nome: "'Concedente ' || id", documento: "LPAD(id::text, LENGTH(documento), '0')", numero_convenio: trocar('numero_convenio', "'CONVÊNIO-TESTE'") },
    desligamentos: {
        supervisor_nome: trocar('supervisor_nome', "'Supervisor de teste'"), empresa: trocar('empresa', "'Empresa de teste'"),
        fichas_anteriores: json('fichas_anteriores'), motivo: trocar('motivo'),
    },
    estagios_rascunhos: { dados: rascunhoAnonimo },
    cadastros_rascunhos: { email: "'rascunho' || MD5(email) || '@exemplo.test'", dados: rascunhoAnonimo },
    faas: { empresa: trocar('empresa', "'Empresa de teste'"), atividades: trocar('atividades'), respostas: json('respostas'), comentarios: trocar('comentarios') },
    facs: {
        supervisor_nome: trocar('supervisor_nome', "'Supervisor de teste'"), empresa: trocar('empresa', "'Empresa de teste'"),
        atividades: trocar('atividades'), comentarios: trocar('comentarios'), local_assinatura: trocar('local_assinatura', "'Videira'"),
    },
    fapos: { comentarios: trocar('comentarios') },
    fares: {
        banca: json('banca'), avaliador_1: trocar('avaliador_1', "'Avaliador de teste 1'"), avaliador_2: trocar('avaliador_2', "'Avaliador de teste 2'"),
        comentarios: trocar('comentarios'),
    },
    fichas_rascunhos: { dados: json('dados') },
    professores: { cpf: 'NULL', empresa_externa: trocar('empresa_externa', "'Empresa de teste'"), funcao_externa: trocar('funcao_externa', "'Função de teste'") },
    relatorios: {
        dados: json('dados'), arquivo: trocar('arquivo', PDF_DE_TESTE), arquivo_nome: trocar('arquivo_nome', "'relatorio-de-teste.pdf'"),
        parecer: trocar('parecer'), historico: json('historico'),
    },
};

// Colunas sem dado pessoal: situações, notas, cursos, períodos e horários.
const MANTIDAS = {
    usuarios: ['avatar_emoji', 'tipo'],
    alunos: ['curso', 'status', 'horario_trabalho', 'ano_curso'],
    atividades: ['status_validacao', 'origem'],
    bancas: ['sala', 'situacao'],
    configuracoes_emails: ['chave'],
    // instruções institucionais do setor de estágios, sem dado pessoal
    configuracao_sipac: ['tipo_documento', 'unidade_destino', 'orientacoes'],
    desligamentos: ['horario_trabalho_anterior'],
    faas: ['periodo', 'notas'],
    facs: ['curso', 'periodo', 'notas'],
    fares: ['periodo', 'resultado'],
    fichas_rascunhos: ['tipo'],
    notificacoes: ['tipo', 'detalhe'],
    professores: ['cargo'],
    relatorios: ['formato', 'situacao'],
};

// Tabelas esvaziadas: as conexões com assistentes de IA (MCP) da produção não
// valem na homologação, nem o registro de consultas da equipe. Apagar o
// cliente apaga conexões, códigos e tokens.
const APAGADAS = ['mcp_clientes', 'mcp_conexoes', 'mcp_codigos', 'mcp_tokens', 'mcp_consultas'];

// Nos JSON, todo texto é trocado, menos datas, horários, números curtos e as
// opções de múltipla escolha (uma palavra minúscula, como "otimo").
const FUNCAO = `
CREATE OR REPLACE FUNCTION pg_temp.anonimizar(j jsonb) RETURNS jsonb LANGUAGE sql AS $f$
    SELECT CASE jsonb_typeof(j)
        WHEN 'object' THEN COALESCE((SELECT jsonb_object_agg(key, pg_temp.anonimizar(value)) FROM jsonb_each(j)), j)
        WHEN 'array' THEN COALESCE((SELECT jsonb_agg(pg_temp.anonimizar(value) ORDER BY ordinality) FROM jsonb_array_elements(j) WITH ORDINALITY), j)
        WHEN 'string' THEN CASE WHEN j #>> '{}' ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9:.]+Z?)?|[0-9]{2}:[0-9]{2}|[0-9]{0,5}([.,][0-9]{1,2})?|[a-z_]{1,20})$'
            THEN j ELSE to_jsonb('Texto de teste'::text) END
        ELSE j END
$f$;`;

// Só mexe no que existe: o backup pode ser de uma versão anterior do sistema.
// Os gatilhos ficam desligados para não recalcular prazos nem datas de registro.
function sqlAnonimizacao() {
    const regras = Object.entries(REGRAS).map(([tabela, colunas]) => ({ tabela, colunas }));
    return `
SET search_path TO public;
SET check_function_bodies TO false;
${FUNCAO}
DO $anonimizar$
DECLARE
    regra jsonb;
    alteracoes text;
BEGIN
    FOR regra IN SELECT value FROM jsonb_array_elements($regras$${JSON.stringify(regras)}$regras$::jsonb) LOOP
        SELECT string_agg(format('%I = %s', c.key, c.value), ', ') INTO alteracoes
        FROM jsonb_each_text(regra->'colunas') c
        JOIN information_schema.columns i ON i.table_schema = 'public' AND i.table_name = regra->>'tabela' AND i.column_name = c.key;
        IF alteracoes IS NOT NULL THEN
            EXECUTE format('ALTER TABLE %I DISABLE TRIGGER USER', regra->>'tabela');
            EXECUTE format('UPDATE %I SET %s', regra->>'tabela', alteracoes);
            EXECUTE format('ALTER TABLE %I ENABLE TRIGGER USER', regra->>'tabela');
        END IF;
    END LOOP;
    -- sessões abertas na produção não valem na homologação
    IF to_regclass('public.session') IS NOT NULL THEN DELETE FROM public.session; END IF;
    IF to_regclass('public.mcp_consultas') IS NOT NULL THEN DELETE FROM public.mcp_consultas; END IF;
    IF to_regclass('public.mcp_clientes') IS NOT NULL THEN DELETE FROM public.mcp_clientes; END IF;
END
$anonimizar$;
`;
}

module.exports = { REGRAS, MANTIDAS, APAGADAS, sqlAnonimizacao };
