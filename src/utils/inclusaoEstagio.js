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
const professoresModel = require('../models/professores');
const usuariosModel = require('../models/usuarios');
const rascunhosModel = require('../models/estagiosRascunhos');
const concedentesModel = require('../models/concedentes');
const { CURSOS, ehCurso } = require('../config/cursos');
const { DIAS_TRABALHO, validarHorarioTrabalho } = require('./horarioTrabalho');
const { validarResponsaveis } = require('./responsaveis');
const { lerMatricula, MENSAGEM_MATRICULA } = require('./matricula');
const dadosEstagio = require('./dadosEstagio');
const { dataLocalIso } = require('./datas');
const { formatarDocumento } = require('./documento');
const supervisorNovo = require('./supervisorNovo');
const { formatarNomeSupervisor: formatarNomeOrientador, temDoisNomesSupervisor: temDoisNomesOrientador } = require('../public/js/estagio');
const fichaCadastro = require('./fichaCadastro');
const escolasPedagogia = require('../config/escolasPedagogia.json');
const { CARGAS_POR_CURSO, ANOS_POR_CURSO, limiteAnosCurso, cursoAnual } = require('../config/cursos');
const { TURNOS, DIAS_FICHA, normalizarNome, turnosDoQuadro } = require('../public/js/previsao-carga');

const { ETAPAS, ETAPA } = require('../config/etapasEstagio');
// etapa de cada grupo de erros de utils/dadosEstagio
const ETAPA_DOS_DADOS = { curso: ETAPA.curso, concedente: ETAPA.concedente, estagio: ETAPA.estagio };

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
        orientador_nome: formatarNomeOrientador(texto(body.orientador_nome, 150)).replace(/\s+/g, ' '),
        // supervisor sem cadastro: os dados dele no lugar da escolha na lista
        supervisor_id: novoSupervisor.supervisor_novo ? '' : idValido(body.supervisor_id),
        ...novoSupervisor,
        ...dadosEstagio.lerCampos(body),
        ficha: body.ficha_detalhada === '1' ? fichaCadastro.ler(body) : null,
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
async function validar(dados, { doEstudante = false, exigirFicha = false, novosDadosAcademicos = false } = {}) {
    const erros = [];
    const errar = (etapa, mensagem) => {
        erros.push(mensagem);
        if (dados.etapaComErro === undefined) dados.etapaComErro = etapa;
    };

    if (exigirFicha && !dados.ficha) errar(ETAPA.estagiario, 'Reabra o formulário para preencher a ficha de cadastro completa.');
    let aluno = null;
    if (dados.modo === 'existente') {
        aluno = dados.aluno_id ? await alunosModel.buscarPorUsuarioId(dados.aluno_id) : null;
        if (!aluno) errar(ETAPA.estagiario, 'Selecione o estudante na lista de espera.');
        else if (aluno.status !== 'lista_espera' || aluno.arquivado) {
            errar(ETAPA.estagiario, doEstudante ? 'Seu estágio já foi definido.' : `${aluno.nome} já tem o estágio definido ou foi arquivado. Escolha outro estudante.`);
            aluno = null;
        } else if (novosDadosAcademicos) {
            if (!ehCurso(dados.curso)) errar(ETAPA.curso, 'Selecione o curso do estudante.');
            if (!/^\d{10}$/.test(dados.matricula || '')) errar(ETAPA.estagiario, 'Informe os 10 dígitos da matrícula.');
            else {
                const titular = await alunosModel.buscarPorMatricula(dados.matricula);
                if (titular && titular.usuario_id !== aluno.usuario_id) errar(ETAPA.estagiario, 'Essa matrícula já está vinculada a outro estudante.');
            }
        } else if (doEstudante && !aluno.matricula) {
            errar(ETAPA.estagiario, 'Informe sua matrícula em "Meu perfil" antes de enviar a solicitação.');
        }
    } else {
        if (!dados.nome) errar(ETAPA.estagiario, 'Informe o nome completo do estudante.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) errar(ETAPA.estagiario, 'Informe um e-mail válido para o estudante.');
        else if (!doEstudante && await usuariosModel.buscarPorEmail(dados.email)) errar(ETAPA.estagiario, 'Já existe uma conta com este e-mail. Se o estudante já se cadastrou, escolha-o em "Estudante já cadastrado".');
        if (!dados.curso) errar(doEstudante ? ETAPA.curso : ETAPA.estagiario, 'Selecione o curso do estudante.');
        if (exigirFicha && !/^\d{10}$/.test(dados.matricula)) errar(ETAPA.estagiario, 'Informe os 10 dígitos da matrícula.');
        else if (!lerMatricula(dados.matricula).valida) errar(ETAPA.estagiario, MENSAGEM_MATRICULA);
        else if (await alunosModel.buscarPorMatricula(dados.matricula)) {
            errar(ETAPA.estagiario, doEstudante
                ? 'Esta matrícula já está cadastrada com outro e-mail. Entre com a conta Google daquele e-mail ou procure o setor de estágios.'
                : 'Já existe um estudante com esta matrícula.');
        }
    }

    if (doEstudante && dados.ficha && !temDoisNomesOrientador(dados.orientador_nome)) {
        errar(ETAPA.orientador, 'Informe pelo menos duas palavras no nome do professor orientador.');
    }
    if (doEstudante && dados.ficha && dados.orientador_nome) {
        const candidatos = (await usuariosModel.listarProfessores()).filter(p => normalizarNome(p.nome) === normalizarNome(dados.orientador_nome));
        const orientador = candidatos.find(p => String(p.id) === dados.orientador_id) || (candidatos.length === 1 ? candidatos[0] : null);
        dados.orientador_id = orientador ? String(orientador.id) : '';
    }
    const indicacaoPendente = doEstudante && dados.ficha && dados.orientador_nome;
    if (!dados.orientador_id && !indicacaoPendente) errar(ETAPA.orientador, doEstudante
        ? 'Selecione o professor orientador ou informe o nome.'
        : 'Selecione um professor orientador cadastrado para aprovar o estágio.');
    let novoSupervisor = null;
    if (dados.supervisor_novo) {
        const conferido = await supervisorNovo.validar(dados);
        conferido.erros.forEach((m) => errar(ETAPA.concedente, m));
        novoSupervisor = conferido.supervisor;
    } else if (doEstudante && !dados.supervisor_id) {
        errar(ETAPA.concedente, 'Selecione o supervisor. Se ele não estiver na lista, marque "Meu supervisor não está na lista" e informe os dados dele.');
    }
    const erroResponsaveis = await validarResponsaveis(dados.supervisor_id || null, dados.orientador_id || null);
    if (erroResponsaveis) errar(dados.supervisor_id ? ETAPA.concedente : ETAPA.orientador, erroResponsaveis);

    const { dias, corpo } = corpoDosHorarios(dados);
    // o quadro de horários é opcional; os dias marcados seguem as regras de sempre
    const { horarioTrabalho, erro: erroHorario } = !dados.ficha?.turnos && dias.length ? validarHorarioTrabalho(dias, corpo) : { horarioTrabalho: {} };
    if (erroHorario) errar(ETAPA.horarios, erroHorario);
    let cpfSupervisor = dados.supervisor_cpf;
    if (!cpfSupervisor && dados.ficha?.dadosPessoais && dados.supervisor_id) {
        cpfSupervisor = (await professoresModel.buscarPorUsuarioId(dados.supervisor_id))?.cpf;
    }
    const ficha = dados.ficha ? await fichaCadastro.validar(dados, horarioTrabalho, errar, { doEstudante, curso: novosDadosAcademicos ? dados.curso : aluno?.curso || dados.curso, cpfSupervisor }) : null;
    const complemento = await dadosEstagio.validarDadosEstagio(dados, { supervisorId: dados.supervisor_id || null, ficha });
    complemento.erros.forEach((e) => errar(ETAPA_DOS_DADOS[e.etapa], e.mensagem));
    if ((!ficha || dados.tipo_estagio !== 'nao_obrigatorio') && !(Number(dados.carga_horaria) >= 1)) errar(ETAPA.concedente, 'Informe a carga horária total, em horas.');
    if (ficha) {
        if (dados.supervisor_id && !dados.supervisor_novo) {
            const lista = [...await usuariosModel.listarSupervisores(), ...await usuariosModel.listarSupervisoresInternos()];
            const supervisor = lista.find(p => String(p.id) === dados.supervisor_id);
            const daConcedente = supervisor?.empresas?.some(nome => normalizarNome(nome) === normalizarNome(ficha.concedente?.nome || ficha.nome));
            if (!daConcedente) errar(ETAPA.concedente, 'Escolha um supervisor vinculado à concedente indicada ou informe os dados de um novo supervisor.');
        }
        dados.concedente_id = ficha.concedente ? String(ficha.concedente.id) : '';
        complemento.valores.fichaCadastro = ficha.registro;
    }

    return { erros, aluno, complemento, horarioTrabalho: ficha?.quadro || horarioTrabalho, novoSupervisor };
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
    const semDocumentos = (lista) => (estudante || doOrientador ? lista.map(({ id, nome, ativo, cpf, empresas }) => ({ id, nome, ativo, cpf: Boolean(cpf), empresas })) : lista);
    const valores = { modo: emEspera.length ? 'existente' : 'novo', horarios: {}, passo: 0, ...dados };
    if (estudante || valores.ficha) {
        valores.ficha = { nome: concedentes.find((c) => String(c.id) === String(valores.concedente_id))?.nome || '', ...valores.ficha };
        const documentoInformado = String(valores.ficha.documento || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const cadastro = documentoInformado
            ? concedentes.find(c => c.ativo && c.documento === documentoInformado)
            : concedentes.find(c => c.ativo && String(c.id) === valores.ficha.referenciaConcedente
                && normalizarNome(c.nome) === normalizarNome(valores.ficha.nome));
        valores.ficha.convenio = cadastro?.numero_convenio || '';
        if (doOrientador) {
            delete valores.ficha.documento;
            delete valores.ficha.dadosPessoais;
        }
    }
    const concedentesDaFicha = concedentes.map(c => ({
        id: c.id, nome: c.nome, convenio: c.numero_convenio || '',
        documento: doOrientador || (estudante && !/^[A-Z0-9]{12}\d{2}$/i.test(c.documento)) ? '' : formatarDocumento(c.documento),
        cpfMascarado: estudante && /^\d{11}$/.test(c.documento) ? '***.' + c.documento.slice(3, 6) + '.' + c.documento.slice(6, 9) + '-**' : '',
    }));
    if (estudante) Object.assign(valores, estudante.novo ? { modo: 'novo' } : { modo: 'existente', aluno_id: String(estudante.usuario_id) });
    if (doOrientador && [...supervisores, ...supervisoresInternos].some((s) => s.cpf && String(s.id) === String(valores.supervisor_id))) valores.supervisor_cpf = '';
    // horários no formato do formulário compartilhado
    const horarioTrabalho = {};
    for (const [dia, h] of Object.entries(valores.horarios || {})) {
        if (h.marcado && h.inicio && h.fim) horarioTrabalho[dia] = { inicio: h.inicio, fim: h.fim };
    }
    const cursoEstudante = estudante?.novoEstagio ? '' : estudante?.curso || solicitacao?.aluno?.curso || '';
    return {
        valores, rascunhoId, erros, emEspera, estudante, solicitacao,
        inicioMinimo: estudante ? dataLocalIso() : '',
        professores: doOrientador ? professores.filter((p) => Number(p.id) === Number(doOrientador)) : professores,
        supervisores: semDocumentos(supervisores), supervisoresInternos: semDocumentos(supervisoresInternos), concedentes: semDocumentos(concedentes), concedentesDaFicha,
        anosCurso: dadosEstagio.ANOS_CURSO, tiposEstagio: dadosEstagio.TIPOS_ESTAGIO,
        limiteAtividades: dadosEstagio.LIMITE_ATIVIDADES, minimoAtividades: dadosEstagio.MINIMO_ATIVIDADES, formatarDocumento,
        cargasPorCurso: CARGAS_POR_CURSO, anosPorCurso: ANOS_POR_CURSO,
        cursoEstudante,
        limiteAnosFicha: limiteAnosCurso(valores.curso || cursoEstudante),
        cursoAnual: cursoAnual(valores.curso || cursoEstudante),
        cursos: CURSOS, diasTrabalho: DIAS_TRABALHO, horarioTrabalho, etapas: ETAPAS,
        escolasPedagogia: valores.ficha ? escolasPedagogia : [],
        turnosFicha: TURNOS, diasFicha: DIAS_FICHA, turnosAnteriores: turnosDoQuadro(horarioTrabalho),
        // depois de um erro, volta para a primeira etapa com problema (ou a salva no rascunho)
        etapaInicial: erros.length ? (dados.etapaComErro || 0) : (valores.passo || 0),
    };
}

module.exports = { ETAPAS, idValido, lerDados, validar, montarTela };
