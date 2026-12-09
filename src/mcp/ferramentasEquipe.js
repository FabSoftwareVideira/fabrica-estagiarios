// Ferramentas do servidor MCP para a equipe interna (escopo estagios:equipe).
// Só leitura. Cada chamada fica no registro de consultas (mcp_consultas), que
// a Administração consulta: quem, por qual ferramenta, qual estudante e quando.
const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const equipe = require('../services/resumoEquipe');
const oauth = require('../models/mcpOauth');
const { veTodosOsEstagios } = require('../config/papeis');
const { versao } = require('../utils/versao');

const SO_LEITURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const INSTRUCOES = 'Consulta, só para leitura, dos estágios do IFC Campus Videira acompanhados pela pessoa que autorizou esta conexão '
    + '(orientador, supervisor do IFC, setor de estágios ou administração). Responda em português. Os dados são de estudantes, '
    + 'muitos menores de idade: use-os só para o acompanhamento do estágio. Para validar atividades, preencher fichas ou alterar '
    + 'dados, oriente a pessoa a usar o sistema.';

const texto = (dados) => ({ content: [{ type: 'text', text: JSON.stringify(dados, null, 2) }] });

function ferramentas(user) {
    const lista = [
        {
            nome: 'meus_estagiarios',
            titulo: 'Meus estagiários',
            descricao: 'Lista os estudantes que a pessoa conectada acompanha (para o setor de estágios e a administração, todos), '
                + 'com situação, concedente, responsáveis, horas validadas e aguardando validação, banca e pendências. '
                + `Paginado, ${equipe.POR_PAGINA} por página.`,
            entrada: {
                situacao: z.enum(equipe.SITUACOES).optional()
                    .describe('Filtra pela situação: lista_espera, em_andamento, aguardando_banca, aguardando_ata, encerrado ou desligado.'),
                curso: z.string().max(100).optional().describe('Parte do nome do curso, por exemplo "Informática".'),
                busca: z.string().max(100).optional().describe('Parte do nome do estudante.'),
                com_pendencias: z.boolean().optional().describe('Só quem tem alguma pendência.'),
                pagina: z.number().int().min(1).optional().describe('Página, a partir de 1.'),
            },
            async executar(args) {
                const dados = await equipe.listarEstagiarios(user, args);
                return { dados, quantidade: dados.estudantes.length };
            },
        },
        {
            nome: 'estagio_do_estudante',
            titulo: 'Estágio de um estudante',
            descricao: 'Detalhe do estágio de um estudante que a pessoa conectada pode consultar: situação, concedente, responsáveis, '
                + 'banca, horas (validadas, aguardando validação, invalidadas) e etapas do cadastro à ata no SIPAC. '
                + 'Aceita o id (de meus_estagiarios), a matrícula ou parte do nome; com mais de um nome igual, devolve a lista para escolher.',
            entrada: {
                estudante: z.string().min(1).max(100).describe('Id, matrícula ou parte do nome do estudante.'),
            },
            async executar({ estudante }) {
                const { dados, alunoId } = await equipe.detalharEstudante(user, estudante);
                return { dados, alunoId, quantidade: alunoId ? 1 : (dados.estudantes || []).length };
            },
        },
        {
            nome: 'minhas_tarefas',
            titulo: 'Minhas tarefas',
            descricao: 'O que está esperando a pessoa conectada: atividades a validar e FAC a preencher (supervisor), relatórios a avaliar, '
                + 'bancas a agendar, atas a concluir, prazos de banca e estágios a aprovar (orientador), próximas bancas e, para o setor de '
                + 'estágios, solicitações a aprovar, atas a registrar no SIPAC e prazos vencidos.',
            entrada: {},
            async executar() {
                const dados = await equipe.minhasTarefas(user);
                return { dados, quantidade: null };
            },
        },
    ];
    if (veTodosOsEstagios(user)) {
        lista.push({
            nome: 'indicadores',
            titulo: 'Indicadores dos estágios',
            descricao: 'Números gerais dos estágios ativos, sem nomes: total, quantos por situação, quantos com pendências e progresso médio, por curso.',
            entrada: {},
            async executar() {
                return { dados: await equipe.indicadores(user), quantidade: null };
            },
        });
    }
    return lista;
}

// Um servidor por requisição, preso à pessoa do token e aos papéis dela agora.
function criarServidorEquipe(user, { conexaoId } = {}) {
    const servidor = new McpServer({ name: 'fabrica-estagiarios', title: 'Controle de Estágio · IFC Videira', version: (versao && versao.rotulo) || '0.0.0' },
        { instructions: INSTRUCOES });
    for (const f of ferramentas(user)) {
        servidor.registerTool(f.nome, {
            title: f.titulo, description: f.descricao, inputSchema: f.entrada, annotations: { title: f.titulo, ...SO_LEITURA },
        }, async (args) => {
            const { dados, alunoId = null, quantidade } = await f.executar(args || {});
            await oauth.registrarConsulta({ usuarioId: user.id, conexaoId, ferramenta: f.nome, alunoId, quantidade });
            return texto(dados);
        });
    }
    return servidor;
}

module.exports = { criarServidorEquipe };
