// Ferramenta registrar_atividade do MCP: o estudante registra uma atividade pelo
// assistente de IA. Mesmas regras da tela "Nova atividade" (validarDadosAtividade e
// atividadesModel.criar); a atividade entra aguardando a validação do supervisor,
// marcada como registrada pelo assistente (origem 'assistente').
const { z } = require('zod');
const alunosModel = require('../models/alunos');
const atividadesModel = require('../models/atividades');
const { validarDadosAtividade } = require('../services/validacaoAtividade');
const { avisar } = require('../services/notificacoes');
const { agoraEmBrasilia, dataLocalIso, formatarDataBr } = require('../utils/datas');

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const ENTRADA = {
    data: z.string().describe('Dia da atividade, no formato AAAA-MM-DD.'),
    hora_inicio: z.string().describe('Horário de início, HH:MM (24 horas), ex.: 08:00.'),
    hora_fim: z.string().describe('Horário de término, HH:MM (24 horas), ex.: 12:00.'),
    descricao: z.string().describe('O que foi feito, em até 140 caracteres, com as palavras do estudante.'),
};

// "Hoje" vai na descrição, gerada a cada requisição: o assistente não sabe a data de Brasília.
function descricao() {
    const agora = agoraEmBrasilia();
    return 'Registra uma atividade de estágio do estudante conectado, que entra aguardando a validação do supervisor. '
        + `Hoje é ${DIAS[agora.getDay()]}, ${dataLocalIso(agora)} (horário de Brasília): use esta data para "hoje", "ontem" etc. `
        + 'Regras: no máximo 6 horas por atividade e 6 horas por dia, nada aos domingos, término depois do início. '
        + 'Antes de registrar, confirme com o estudante a data, os horários e a descrição; não invente horários nem atividades. '
        + 'Para várias atividades, chame uma vez para cada.';
}

const falha = (texto) => ({ isError: true, content: [{ type: 'text', text: texto }] });
const resposta = (dados) => ({ content: [{ type: 'text', text: JSON.stringify(dados, null, 2) }] });

async function registrar(usuarioId, conexaoId, entrada) {
    const aluno = await alunosModel.buscarPorUsuarioId(usuarioId);
    if (!aluno || aluno.status !== 'em_andamento' || aluno.arquivado || aluno.encerrado_em) {
        return falha('Só dá para registrar atividades com o estágio em andamento (não arquivado nem encerrado). '
            + 'Consulte a situação com a ferramenta meu_estagio.');
    }
    const formData = {
        data: String(entrada.data || '').trim(),
        hora_inicio: String(entrada.hora_inicio || '').trim(),
        hora_fim: String(entrada.hora_fim || '').trim(),
        descricao: String(entrada.descricao || ''),
    };
    const validacao = await validarDadosAtividade(formData, usuarioId);
    if (validacao.erro) return falha(`Atividade não registrada. ${validacao.erro}`);

    const criada = await atividadesModel.criar({
        alunoId: usuarioId,
        data: formData.data,
        horaInicio: formData.hora_inicio,
        horaFim: formData.hora_fim,
        horas: validacao.horas,
        descricao: validacao.descricao,
        empresaAtual: aluno.empresa,
        supervisorAtual: aluno.supervisor_id,
        versaoAtual: aluno.versao_estagio,
        conexaoMcp: conexaoId,
    });
    if (!criada) return falha('Atividade não registrada: o estágio ou as atividades deste dia mudaram agora há pouco. Consulte e tente de novo.');

    await avisar('atividades_novas', aluno.usuario_id, aluno.supervisor_id);
    const dia = new Date(`${formData.data}T12:00:00`);
    return resposta({
        registrada: true,
        id: criada.id,
        data: formData.data,
        dia: `${DIAS[dia.getDay()]}, ${formatarDataBr(formData.data)}`,
        horario: `${formData.hora_inicio} às ${formData.hora_fim}`,
        horas: Number(validacao.horas),
        descricao: validacao.descricao,
        situacao: 'aguardando validação do supervisor',
        observacao: 'Para corrigir ou excluir, use a tela de atividades do sistema (enquanto não for validada).',
    });
}

// atividades: 'liberado' (registra), 'reconectar' (conexão antiga, só de leitura) ou 'desligado'
function registrarFerramenta(servidor, usuarioId, { conexaoId, atividades }) {
    if (atividades === 'desligado') return;
    servidor.registerTool('registrar_atividade', {
        title: 'Registrar atividade',
        description: descricao(),
        inputSchema: ENTRADA,
        annotations: { title: 'Registrar atividade', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async (entrada) => {
        if (atividades !== 'liberado') {
            return falha('Esta conexão foi autorizada só para consulta. Para registrar atividades pelo assistente, '
                + 'o estudante precisa desconectar e conectar de novo, autorizando o registro de atividades.');
        }
        return registrar(usuarioId, conexaoId, entrada);
    });
}

module.exports = { registrarFerramenta };
