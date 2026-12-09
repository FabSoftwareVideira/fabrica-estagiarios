// Consultas da equipe interna (orientador, supervisor do IFC, setor de
// estágios, administrador) pelo servidor MCP. Quem vê o quê segue as telas:
// - lista: a do painel (alunosModel.listar com professorId) ou, para quem vê
//   todos os estágios, a do Acompanhamento;
// - um estudante: podeVerAluno, a mesma guarda da tela do estudante;
// - etapa, percentual e pendências: acompanhamentoModel (detalhar).
// Nada de CPF, e-mail, telefone, endereço ou notas de FAC e FAPO.
const acompanhamentoModel = require('../models/acompanhamento');
const alunosModel = require('../models/alunos');
const bancasModel = require('../models/bancas');
const rascunhosModel = require('../models/estagiosRascunhos');
const usuariosModel = require('../models/usuarios');
const { veTodosOsEstagios } = require('../config/papeis');
const { podeVerAluno } = require('../utils/acessoAluno');
const { formatarDataBr } = require('../utils/datas');
const resumoEstagio = require('./resumoEstagio');

const POR_PAGINA = 25;
const PRAZO_BANCA_AVISO = 15; // dias que faltam para o prazo da banca virar tarefa
const mesmaPessoa = (id, user) => id != null && Number(id) === Number(user.id);
const normalizar = (texto) => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

// O motivo do desligamento pode ser pessoal: fica só na tela.
const pendenciasSemMotivo = (pendencias) => pendencias.map((p) => (p.startsWith('Desligado de ') ? 'Desligado: aguarda novo estágio' : p));

// Estudantes da lista da pessoa: todos (setor e administrador) ou os do painel.
async function estudantesDaLista(user) {
    const todos = await acompanhamentoModel.listarEstudantes();
    if (veTodosOsEstagios(user)) return todos;
    const { alunos } = await alunosModel.listar({ professorId: user.id, limite: 10000, offset: 0 });
    const ids = new Set(alunos.map((a) => a.usuario_id));
    return todos.filter((a) => ids.has(a.usuario_id));
}

function papelNoEstagio(user, a) {
    const papeis = [];
    if (mesmaPessoa(a.orientador_id, user)) papeis.push('orientador');
    if (mesmaPessoa(a.supervisor_id, user)) papeis.push('supervisor');
    return papeis;
}

function itemDaLista(user, a) {
    return {
        id: a.usuario_id,
        nome: a.nome,
        curso: a.cursoCurto,
        situacao: a.etapaLabel,
        concedente: a.empresa || null,
        orientador: a.orientador_nome || null,
        supervisor: a.supervisor_nome || null,
        carga_horaria: a.carga,
        horas_validadas: a.validadas,
        percentual_validado: a.percentual,
        horas_aguardando_validacao: a.pendentes,
        banca_agendada: a.banca_data ? formatarDataBr(a.banca_data) : null,
        pendencias: pendenciasSemMotivo(a.pendencias),
        seu_papel: papelNoEstagio(user, a),
    };
}

const SITUACOES = acompanhamentoModel.ETAPAS_ACOMPANHAMENTO.map((e) => e.chave);

async function listarEstagiarios(user, { situacao, curso, busca, com_pendencias: comPendencias, pagina = 1 } = {}) {
    const termo = normalizar(busca);
    const cursoProcurado = normalizar(curso);
    const lista = (await estudantesDaLista(user)).filter((a) => (!situacao || a.etapa === situacao)
        && (!cursoProcurado || normalizar(a.curso).includes(cursoProcurado))
        && (!termo || normalizar(a.nome).includes(termo))
        && (!comPendencias || a.pendencias.length > 0));
    const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    const atual = Math.min(Math.max(1, Number.parseInt(pagina, 10) || 1), totalPaginas);
    return {
        visao: veTodosOsEstagios(user) ? 'todos os estágios (setor de estágios)' : 'estudantes que você orienta ou supervisiona',
        total: lista.length,
        pagina: atual,
        total_paginas: totalPaginas,
        estudantes: lista.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA).map((a) => itemDaLista(user, a)),
    };
}

// Um estudante, pelo id, pelo nome (parte dele) ou pela matrícula. Devolve
// também o id encontrado, para o registro de consultas.
async function detalharEstudante(user, estudante) {
    const termo = String(estudante ?? '').trim();
    const candidatos = /^\d{1,9}$/.test(termo)
        ? [...new Set([Number(termo), ...await alunosModel.buscarIdsPorNomeOuMatricula(termo)])]
        : await alunosModel.buscarIdsPorNomeOuMatricula(termo);
    const visiveis = [];
    for (const id of candidatos) {
        const aluno = await alunosModel.buscarPorUsuarioId(id);
        if (aluno && await podeVerAluno(user, aluno)) visiveis.push(aluno);
    }
    if (!visiveis.length) {
        return { dados: { encontrados: 0, mensagem: 'Nenhum estudante com esse nome, matrícula ou id entre os que você pode consultar.' }, alunoId: null };
    }
    if (visiveis.length > 1) {
        return {
            dados: {
                encontrados: visiveis.length,
                mensagem: 'Há mais de um estudante com esse nome. Consulte de novo informando o id.',
                estudantes: visiveis.map((a) => ({ id: a.usuario_id, nome: a.nome, curso: a.curso, situacao: resumoEstagio.situacaoDe(a).rotulo })),
            },
            alunoId: null,
        };
    }
    const [aluno] = visiveis;
    const { estudante: _nome, ...estagio } = await resumoEstagio.meuEstagio(aluno.usuario_id);
    return {
        dados: {
            id: aluno.usuario_id,
            nome: aluno.nome,
            seu_papel: papelNoEstagio(user, aluno),
            estagio,
            horas: await resumoEstagio.minhasHoras(aluno.usuario_id),
            etapas: await resumoEstagio.minhasPendencias(aluno.usuario_id),
        },
        alunoId: aluno.usuario_id,
    };
}

const resumoTarefa = (a, extra = {}) => ({ id: a.usuario_id, estudante: a.nome, curso: a.cursoCurto, ...extra });

// O que espera a própria pessoa, conforme os papéis dela em cada estágio.
async function minhasTarefas(user) {
    const todos = await acompanhamentoModel.listarEstudantes();
    const comoSupervisor = todos.filter((a) => mesmaPessoa(a.supervisor_id, user));
    const comoOrientador = todos.filter((a) => mesmaPessoa(a.orientador_id, user));
    const tarefas = {};

    if (comoSupervisor.length) {
        tarefas.validar_atividades = comoSupervisor
            .filter((a) => a.pendentes > 0 && !['encerrado', 'aguardando_ata'].includes(a.etapa))
            .map((a) => resumoTarefa(a, { horas_aguardando: a.pendentes }));
        tarefas.preencher_fac = (await alunosModel.listarPendentesFac(user.id))
            .map((a) => ({ id: a.usuario_id, estudante: a.nome }));
    }
    if (comoOrientador.length) {
        tarefas.avaliar_relatorio = comoOrientador.filter((a) => a.relatorio_situacao === 'enviado').map((a) => resumoTarefa(a));
        tarefas.agendar_banca = comoOrientador
            .filter((a) => a.etapa === 'aguardando_banca' && !a.banca_data && !a.banca_realizada && a.relatorio_situacao === 'aprovado')
            .map((a) => resumoTarefa(a));
        tarefas.concluir_ata_da_banca = comoOrientador
            .filter((a) => a.etapa === 'aguardando_banca' && a.banca_realizada)
            .map((a) => resumoTarefa(a));
        tarefas.prazo_da_banca = comoOrientador
            .filter((a) => a.prazoBanca && a.prazoBanca.restantes <= PRAZO_BANCA_AVISO)
            .map((a) => resumoTarefa(a, { dias_restantes: a.prazoBanca.restantes, vencido: a.prazoBanca.vencido }));
    }
    const solicitacoesComoOrientador = await rascunhosModel.listarSolicitacoes({ orientadorId: user.id });
    if (solicitacoesComoOrientador.length) {
        tarefas.aprovar_estagio = solicitacoesComoOrientador.map((r) => ({ estudante: r.estagiario, concedente: r.concedente || null }));
    }
    tarefas.proximas_bancas = (await bancasModel.listarProximasDoProfessor(user.id)).map((b) => ({
        estudante: b.aluno_nome,
        data: formatarDataBr(b.data),
        horario: `${b.hora_inicio} às ${b.hora_fim}`,
        local: b.sala || null,
        seu_papel: mesmaPessoa(b.orientador_id, user) ? 'orientador' : 'avaliador',
    }));

    if (veTodosOsEstagios(user)) {
        tarefas.setor_de_estagios = {
            estagios_para_aprovar: (await rascunhosModel.listarSolicitacoes()).map((r) => ({ estudante: r.estagiario, concedente: r.concedente || null, orientador: r.orientador || null })),
            atas_para_registrar_no_sipac: todos.filter((a) => a.etapa === 'aguardando_ata').map((a) => resumoTarefa(a)),
            prazos_de_banca_vencidos: todos.filter((a) => a.prazoBanca && a.prazoBanca.vencido)
                .map((a) => resumoTarefa(a, { dias_desde_o_termino: a.prazoBanca.dias, orientador: a.orientador_nome || null })),
            supervisores_aguardando_aprovacao: await usuariosModel.contarSupervisoresPendentes(),
        };
    }
    // só o que tem item, para o assistente não listar categorias vazias
    return Object.fromEntries(Object.entries(tarefas).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v != null)));
}

// Números agregados do Acompanhamento, sem nomes. Só setor e administrador.
async function indicadores(user) {
    if (!veTodosOsEstagios(user)) return { mensagem: 'Os indicadores gerais são do setor de estágios e da administração.' };
    const { geral, cursos } = acompanhamentoModel.resumir(await acompanhamentoModel.listarEstudantes());
    const rotulos = Object.fromEntries(acompanhamentoModel.ETAPAS_ACOMPANHAMENTO.map((e) => [e.chave, e.label]));
    const porSituacao = (etapas) => Object.fromEntries(Object.entries(etapas).map(([chave, n]) => [rotulos[chave], n]));
    return {
        observacao: 'Estágios ativos (não arquivados), de contas ativas.',
        total: geral.total,
        com_pendencias: geral.comPendencias,
        por_situacao: porSituacao(geral.etapas),
        por_curso: cursos.map((c) => ({
            curso: c.nome, total: c.total, com_pendencias: c.comPendencias, progresso_medio_percentual: c.progressoMedio,
            por_situacao: porSituacao(c.etapas),
        })),
    };
}

module.exports = { listarEstagiarios, detalharEstudante, minhasTarefas, indicadores, SITUACOES, POR_PAGINA };
