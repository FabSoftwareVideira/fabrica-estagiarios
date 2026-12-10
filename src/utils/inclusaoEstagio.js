// Formulário de inclusão de estágio, em etapas: estagiário → orientador →
// concedente → horários → revisão. É usado por:
// - o setor de estágios (/professor/estagios), que conclui a inclusão;
// - o próprio estudante, no primeiro cadastro (/cadastro, ainda sem conta) ou
//   depois (/aluno/estagio): preenche e envia para aprovação. Ele não cadastra
//   concedente: escolhe da lista. O supervisor também vem da lista; se ainda não
//   tiver cadastro, ele informa os dados e a conta é criada na aprovação
//   (utils/supervisorNovo);
// - o orientador escolhido pelo estudante, que revisa e aprova a solicitação.
const alunosModel = require('../models/alunos');
const usuariosModel = require('../models/usuarios');
const rascunhosModel = require('../models/estagiosRascunhos');
const concedentesModel = require('../models/concedentes');
const { CURSOS, ehCurso } = require('../config/cursos');
const { DIAS_TRABALHO, validarHorarioTrabalho } = require('./horarioTrabalho');
const { validarResponsaveis } = require('./responsaveis');
const { lerMatricula, MENSAGEM_MATRICULA } = require('./matricula');
const dadosEstagio = require('./dadosEstagio');
const { formatarDocumento } = require('./documento');
const supervisorNovo = require('./supervisorNovo');

const ETAPAS = ['Estagiário', 'Orientador', 'Concedente', 'Horários', 'Revisão'];
// etapa de cada grupo de erros de utils/dadosEstagio
const ETAPA_DOS_DADOS = { estagiario: 0, concedente: 2 };

const texto = (valor, max) => (typeof valor === 'string' ? valor.trim().slice(0, max) : '');
const idValido = (valor) => (/^[1-9]\d{0,9}$/.test(String(valor || '')) ? String(valor) : '');

// Lê o formulário num objeto simples: é o que vai para o rascunho e o que
// volta para a tela quando há erro.
function lerDados(body) {
    const marcados = [].concat(body.dias_trabalho || []).map(String).filter((d) => /^[1-6]$/.test(d));
    const horarios = {};
    for (const dia of DIAS_TRABALHO) {
        const inicio = texto(body[`horario_inicio_${dia.id}`], 5);
        const fim = texto(body[`horario_fim_${dia.id}`], 5);
        if (marcados.includes(String(dia.id)) || inicio || fim) horarios[dia.id] = { inicio, fim, marcado: marcados.includes(String(dia.id)) };
    }
    const passo = Number.parseInt(body.passo, 10);
    const novoSupervisor = supervisorNovo.lerCampos(body);
    return {
        modo: body.modo === 'existente' ? 'existente' : 'novo',
        aluno_id: idValido(body.aluno_id),
        nome: texto(body.nome, 150),
        email: texto(body.email, 150).toLowerCase(),
        // sem espaços; a validação (só números) acontece ao incluir, para o rascunho guardar o que foi digitado
        matricula: texto(body.matricula, 30).replace(/\s+/g, ''),
        curso: ehCurso(body.curso) ? body.curso : '',
        orientador_id: idValido(body.orientador_id),
        // supervisor sem cadastro: os dados dele no lugar da escolha na lista
        supervisor_id: novoSupervisor.supervisor_novo ? '' : idValido(body.supervisor_id),
        ...novoSupervisor,
        ...dadosEstagio.lerCampos(body),
        carga_horaria: /^\d{1,4}$/.test(String(body.carga_horaria || '')) ? String(body.carga_horaria) : '',
        horarios,
        passo: Number.isInteger(passo) && passo >= 0 && passo < ETAPAS.length ? passo : 0,
    };
}

// Converte de volta para os nomes de campo usados por validarHorarioTrabalho.
function corpoDosHorarios(dados) {
    const corpo = {};
    const dias = [];
    for (const [dia, h] of Object.entries(dados.horarios || {})) {
        if (h.marcado) dias.push(dia);
        corpo[`horario_inicio_${dia}`] = h.inicio;
        corpo[`horario_fim_${dia}`] = h.fim;
    }
    return { dias, corpo };
}

// Confere o formulário completo. Marca em dados.etapaComErro a primeira etapa com problema.
// doEstudante: o próprio estudante preenche. No primeiro cadastro (modo "novo"), a
// rota já conferiu que o e-mail do Google não tem cadastro.
async function validar(dados, { doEstudante = false } = {}) {
    const erros = [];
    const errar = (etapa, mensagem) => {
        erros.push(mensagem);
        if (dados.etapaComErro === undefined) dados.etapaComErro = etapa;
    };

    let aluno = null;
    if (dados.modo === 'existente') {
        aluno = dados.aluno_id ? await alunosModel.buscarPorUsuarioId(dados.aluno_id) : null;
        if (!aluno) errar(0, 'Selecione o estudante na lista de espera.');
        else if (aluno.status !== 'lista_espera' || aluno.arquivado) {
            errar(0, doEstudante ? 'Seu estágio já foi definido.' : `${aluno.nome} já tem o estágio definido ou foi arquivado. Escolha outro estudante.`);
            aluno = null;
        } else if (doEstudante && !aluno.matricula) {
            errar(0, 'Informe sua matrícula em "Meu perfil" antes de enviar a solicitação.');
        }
    } else {
        if (!dados.nome) errar(0, 'Informe o nome completo do estudante.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) errar(0, 'Informe um e-mail válido para o estudante.');
        else if (!doEstudante && await usuariosModel.buscarPorEmail(dados.email)) errar(0, 'Já existe uma conta com este e-mail. Se o estudante já se cadastrou, escolha-o em "Estudante já cadastrado".');
        if (!dados.curso) errar(0, 'Selecione o curso do estudante.');
        if (!lerMatricula(dados.matricula).valida) errar(0, MENSAGEM_MATRICULA);
        else if (await alunosModel.buscarPorMatricula(dados.matricula)) {
            errar(0, doEstudante
                ? 'Esta matrícula já está cadastrada com outro e-mail. Entre com a conta Google daquele e-mail ou procure o setor de estágios.'
                : 'Já existe um estudante com esta matrícula.');
        }
    }

    if (!dados.orientador_id) errar(1, 'Selecione o professor orientador.');
    let novoSupervisor = null;
    if (dados.supervisor_novo) {
        const conferido = await supervisorNovo.validar(dados);
        conferido.erros.forEach((m) => errar(2, m));
        novoSupervisor = conferido.supervisor;
    } else if (doEstudante && !dados.supervisor_id) {
        errar(2, 'Selecione o supervisor. Se ele não estiver na lista, marque "Meu supervisor não está na lista" e informe os dados dele.');
    }
    const erroResponsaveis = await validarResponsaveis(dados.supervisor_id || null, dados.orientador_id || null);
    if (erroResponsaveis) errar(dados.supervisor_id ? 2 : 1, erroResponsaveis);

    const complemento = await dadosEstagio.validarDadosEstagio(dados, { supervisorId: dados.supervisor_id || null });
    complemento.erros.forEach((e) => errar(ETAPA_DOS_DADOS[e.etapa], e.mensagem));
    if (!(Number(dados.carga_horaria) >= 1)) errar(2, 'Informe a carga horária total, em horas.');

    const { dias, corpo } = corpoDosHorarios(dados);
    // o quadro de horários é opcional; os dias marcados seguem as regras de sempre
    const { horarioTrabalho, erro: erroHorario } = dias.length ? validarHorarioTrabalho(dias, corpo) : { horarioTrabalho: {} };
    if (erroHorario) errar(3, erroHorario);

    return { erros, aluno, complemento, horarioTrabalho, novoSupervisor };
}

// Variáveis da tela. "estudante" é o aluno que preenche a própria solicitação;
// "solicitacao" é a solicitação de um estudante aberta por quem aprova; se for o
// orientador escolhido, solicitacao.doOrientador é o id dele.
async function montarTela({ dados = {}, rascunhoId = '', erros = [], estudante = null, solicitacao = null } = {}) {
    const doOrientador = solicitacao && solicitacao.doOrientador;
    const [emEspera, professores, supervisores, supervisoresInternos, concedentes] = await Promise.all([
        estudante || doOrientador ? [] : rascunhosModel.listarEstudantesEmEspera(),
        usuariosModel.listarProfessores(),
        usuariosModel.listarSupervisores(),
        usuariosModel.listarSupervisoresInternos(),
        concedentesModel.listarParaSelecao(),
    ]);
    // CPF de supervisor e documento de concedente ficam com o setor; os demais
    // veem só nomes e se o supervisor já tem CPF cadastrado
    const semDocumentos = (lista) => (estudante || doOrientador ? lista.map(({ id, nome, ativo, cpf }) => ({ id, nome, ativo, cpf: Boolean(cpf) })) : lista);
    const valores = { modo: emEspera.length ? 'existente' : 'novo', horarios: {}, passo: 0, ...dados };
    if (estudante) Object.assign(valores, estudante.novo ? { modo: 'novo' } : { modo: 'existente', aluno_id: String(estudante.usuario_id) });
    if (doOrientador && [...supervisores, ...supervisoresInternos].some((s) => s.cpf && String(s.id) === String(valores.supervisor_id))) valores.supervisor_cpf = '';
    // horários no formato do formulário compartilhado
    const horarioTrabalho = {};
    for (const [dia, h] of Object.entries(valores.horarios || {})) {
        if (h.marcado && h.inicio && h.fim) horarioTrabalho[dia] = { inicio: h.inicio, fim: h.fim };
    }
    return {
        valores, rascunhoId, erros, emEspera, estudante, solicitacao,
        professores: doOrientador ? professores.filter((p) => Number(p.id) === Number(doOrientador)) : professores,
        supervisores: semDocumentos(supervisores), supervisoresInternos: semDocumentos(supervisoresInternos), concedentes: semDocumentos(concedentes),
        anosCurso: dadosEstagio.ANOS_CURSO, tiposEstagio: dadosEstagio.TIPOS_ESTAGIO,
        limiteAtividades: dadosEstagio.LIMITE_ATIVIDADES, minimoAtividades: dadosEstagio.MINIMO_ATIVIDADES, formatarDocumento,
        cursos: CURSOS, diasTrabalho: DIAS_TRABALHO, horarioTrabalho, etapas: ETAPAS,
        // depois de um erro, volta para a primeira etapa com problema (ou a salva no rascunho)
        etapaInicial: erros.length ? (dados.etapaComErro || 0) : (valores.passo || 0),
    };
}

module.exports = { ETAPAS, idValido, lerDados, validar, montarTela };
