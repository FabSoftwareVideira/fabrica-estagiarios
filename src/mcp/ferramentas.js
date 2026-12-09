// Ferramentas do servidor MCP. Todas só leem, e sempre o estágio de quem
// autorizou o assistente: nenhuma recebe o id de outro estudante.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const resumo = require('../services/resumoEstagio');
const { versao } = require('../utils/versao');

const SO_LEITURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const FERRAMENTAS = [
    {
        nome: 'meu_estagio',
        titulo: 'Meu estágio',
        descricao: 'Situação do estágio do estudante conectado (lista de espera, em andamento, aguardando banca, '
            + 'aguardando ata no SIPAC, encerrado, desligado ou arquivado), concedente, supervisor, orientador, '
            + 'carga horária e a banca, se agendada.',
        consultar: resumo.meuEstagio,
    },
    {
        nome: 'minhas_horas',
        titulo: 'Minhas horas',
        descricao: 'Horas de estágio do estudante conectado: validadas pelo supervisor, aguardando validação, '
            + 'quanto falta para a carga horária, percentual, previsão de término e as atividades ainda não validadas ou invalidadas.',
        consultar: resumo.minhasHoras,
    },
    {
        nome: 'minhas_pendencias',
        titulo: 'Minhas pendências',
        descricao: 'Etapas do estágio do estudante conectado, do cadastro à ata no SIPAC (horas, FAC, FAA, relatório, '
            + 'FAPO, banca, ata), com o que já foi concluído, o que falta, quem é o responsável e a etapa atual.',
        consultar: resumo.minhasPendencias,
    },
];

const INSTRUCOES = 'Consulta, só para leitura, do estágio do estudante do IFC Campus Videira que autorizou esta conexão. '
    + 'Responda em português. Para alterar dados, registrar atividades ou enviar fichas, oriente o estudante a usar o sistema.';

// Um servidor por requisição (transporte sem estado), já preso à pessoa do token.
function criarServidorMcp(usuarioId) {
    const servidor = new McpServer({ name: 'fabrica-estagiarios', title: 'Controle de Estágio · IFC Videira', version: (versao && versao.rotulo) || '0.0.0' },
        { instructions: INSTRUCOES });
    for (const f of FERRAMENTAS) {
        servidor.registerTool(f.nome, { title: f.titulo, description: f.descricao, annotations: { title: f.titulo, ...SO_LEITURA } },
            async () => {
                const dados = await f.consultar(usuarioId);
                return { content: [{ type: 'text', text: JSON.stringify(dados, null, 2) }] };
            });
    }
    return servidor;
}

module.exports = { criarServidorMcp, FERRAMENTAS };
