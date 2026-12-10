// Ferramentas do servidor MCP para o estudante. As consultas só leem, e sempre o
// estágio de quem autorizou o assistente: nenhuma recebe o id de outro estudante.
// A única que grava, registrar_atividade, fica em registrarAtividade.js.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const resumo = require('../services/resumoEstagio');
const { versao } = require('../utils/versao');
const { registrarFerramenta } = require('./registrarAtividade');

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
const INSTRUCOES_REGISTRO = 'Consulta do estágio do estudante do IFC Campus Videira que autorizou esta conexão e registro das atividades dele. '
    + 'Responda em português. Só registre uma atividade quando o estudante pedir, depois de confirmar com ele a data, os horários e a descrição. '
    + 'Para corrigir ou excluir atividades, alterar dados ou enviar fichas, oriente o estudante a usar o sistema.';

// Um servidor por requisição (transporte sem estado), já preso à pessoa do token.
// atividades: 'liberado', 'reconectar' ou 'desligado' (ver src/mcp/rotas.js).
function criarServidorMcp(usuarioId, { conexaoId = null, atividades = 'desligado' } = {}) {
    const servidor = new McpServer({ name: 'fabrica-estagiarios', title: 'Controle de Estágio · IFC Videira', version: (versao && versao.rotulo) || '0.0.0' },
        { instructions: atividades === 'liberado' ? INSTRUCOES_REGISTRO : INSTRUCOES });
    for (const f of FERRAMENTAS) {
        servidor.registerTool(f.nome, { title: f.titulo, description: f.descricao, annotations: { title: f.titulo, ...SO_LEITURA } },
            async () => {
                const dados = await f.consultar(usuarioId);
                return { content: [{ type: 'text', text: JSON.stringify(dados, null, 2) }] };
            });
    }
    registrarFerramenta(servidor, usuarioId, { conexaoId, atividades });
    return servidor;
}

module.exports = { criarServidorMcp, FERRAMENTAS };
