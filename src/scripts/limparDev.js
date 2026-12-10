// Limpa os dados de estágio do banco de desenvolvimento, mantendo os usuários.
//
//   npm run limpar:dev
//   docker exec fabrica-estagiarios-dev-web npm run limpar:dev
//
// Apaga atividades, fichas, relatórios, bancas, desligamentos, rascunhos,
// concedentes, notificações e envios do relatório semanal. Cada estudante volta
// à lista de espera com matrícula, curso e ano do curso preservados. Usuários,
// professores, configurações, sessões e conexões do MCP ficam como estão.
// Tudo numa transação: se algo falhar, nada muda.
const { pool } = require('../config/database');
const { emHomologacao } = require('../config/ambiente');

// filhas antes das mães, para respeitar as chaves estrangeiras
const TABELAS = [
    'notificacoes',
    'lembretes_atividades',
    'envios_relatorios_semanais',
    'atividades',
    'desligamentos',
    'faas',
    'facs',
    'fapos',
    'fares',
    'fichas_rascunhos',
    'relatorios',
    'bancas',
    'estagios_rascunhos',
    'cadastros_rascunhos',
];

// dados do estágio guardados na linha do estudante; matrícula, curso e ano do curso ficam
const REINICIAR_ALUNO = `UPDATE alunos SET
    status = 'lista_espera', empresa = NULL, concedente_id = NULL, supervisor_id = NULL, orientador_id = NULL,
    carga_horaria = DEFAULT, horario_trabalho = DEFAULT, versao_estagio = DEFAULT, arquivado = false,
    encerrado_em = NULL, horas_cumpridas_em = NULL, relatorio_atualizado_em = NOW(),
    aviso_conclusao_versao = NULL, aviso_conclusao_manual_em = NULL, aviso_prazo_banca_versao = NULL,
    ata_publicada_em = NULL, ata_publicada_por = NULL, ata_publicada_referencia = NULL,
    ata_sipac_em = NULL, ata_sipac_por = NULL, ata_sipac_referencia = NULL,
    auxilio_estudantil = NULL, atividades_previstas = NULL, estagio_obrigatorio = NULL, remunerado = NULL`;

async function executar() {
    if (process.env.APP_ENV !== 'development' || emHomologacao()) {
        throw new Error('limpar:dev só roda no ambiente de desenvolvimento (APP_ENV=development, fora da homologação).');
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const apagados = {};
        for (const tabela of TABELAS) {
            apagados[tabela] = (await client.query(`DELETE FROM ${tabela}`)).rowCount;
        }
        const estudantes = (await client.query(REINICIAR_ALUNO)).rowCount;
        // concedentes por último: alunos já não apontam para elas
        apagados.concedentes = (await client.query('DELETE FROM concedentes')).rowCount;
        await client.query('COMMIT');

        for (const [tabela, n] of Object.entries(apagados)) if (n) console.log(`[limpar:dev] ${tabela}: ${n} apagado(s)`);
        console.log(`[limpar:dev] ${estudantes} estudante(s) de volta à lista de espera. Usuários mantidos.`);
    } catch (erro) {
        await client.query('ROLLBACK');
        throw erro;
    } finally {
        client.release();
    }
}

if (require.main === module) {
    executar()
        .catch((erro) => {
            console.error(`[limpar:dev] ${erro.message}`);
            process.exitCode = 1;
        })
        .finally(() => pool.end());
}

module.exports = { executar, TABELAS };
