// Dados complementares do estágio, comuns à inclusão pelo setor de estágios, à
// aprovação do cadastro e à edição do estágio: ano do curso, auxílio estudantil,
// concedente, CPF do supervisor, atividades previstas, tipo e remuneração.
const concedentesModel = require('../models/concedentes');
const professoresModel = require('../models/professores');
const { lerDocumento } = require('./documento');

const ANOS_CURSO = [
    { chave: '1', rotulo: '1º ano' },
    { chave: '2', rotulo: '2º ano' },
    { chave: '3', rotulo: '3º ano' },
    { chave: '4', rotulo: '4º ano' },
    { chave: '5', rotulo: '5º ano' },
    { chave: 'integralizado', rotulo: 'Finalizado (integralizado)' },
];
const TIPOS_ESTAGIO = [
    { chave: 'obrigatorio', rotulo: 'Obrigatório', detalhe: 'Faz parte do curso. Não é remunerado.' },
    { chave: 'nao_obrigatorio', rotulo: 'Não obrigatório', detalhe: 'Atividade opcional. Pode ser remunerado.' },
];
const LIMITE_ATIVIDADES = 500;
const MINIMO_ATIVIDADES = 30;

const rotuloAno = (chave) => (ANOS_CURSO.find((a) => a.chave === chave) || {}).rotulo || '';
const texto = (valor, max) => (typeof valor === 'string' ? valor.trim().slice(0, max) : '');

// Campos como vieram do formulário (o rascunho guarda assim e a tela os devolve).
function lerCampos(body) {
    return {
        ano_curso: ANOS_CURSO.some((a) => a.chave === body.ano_curso) ? body.ano_curso : '',
        auxilio_estudantil: body.auxilio_estudantil === 'on' ? 'on' : '',
        concedente_id: /^[1-9]\d{0,9}$/.test(String(body.concedente_id || '')) ? String(body.concedente_id) : '',
        atividades_previstas: texto(body.atividades_previstas, LIMITE_ATIVIDADES),
        tipo_estagio: TIPOS_ESTAGIO.some((t) => t.chave === body.tipo_estagio) ? body.tipo_estagio : '',
        remunerado: body.remunerado === 'on' ? 'on' : '',
        supervisor_cpf: texto(body.supervisor_cpf, 20),
    };
}

// Campos do formulário a partir de um estágio já gravado (para editar).
function camposDoAluno(aluno) {
    return {
        ano_curso: aluno.ano_curso || '',
        auxilio_estudantil: aluno.auxilio_estudantil ? 'on' : '',
        concedente_id: aluno.concedente_id ? String(aluno.concedente_id) : '',
        atividades_previstas: aluno.atividades_previstas || '',
        tipo_estagio: aluno.estagio_obrigatorio == null ? '' : (aluno.estagio_obrigatorio ? 'obrigatorio' : 'nao_obrigatorio'),
        remunerado: aluno.remunerado ? 'on' : '',
        supervisor_cpf: aluno.supervisor_cpf || '',
    };
}

// Valida os campos. "exigir" vale para um estágio novo (inclusão e aprovação);
// na edição, o que ficar em branco mantém o valor atual, para não travar a
// edição de estágios definidos antes destes campos existirem.
// Devolve { erros: [{ etapa: 'estagiario' | 'concedente', mensagem }], valores }.
async function validarDadosEstagio(campos, { supervisorId = null, exigir = true, atual = null, ficha = null } = {}) {
    const erros = [];
    const errar = (etapa, mensagem) => erros.push({ etapa, mensagem });
    const manter = !exigir && atual;

    let anoCurso = campos.ano_curso || null;
    if (!anoCurso && manter) anoCurso = atual.ano_curso || null;
    if (!anoCurso && exigir) errar('estagiario', 'Informe o ano do curso do estudante.');

    let concedente = null;
    if (ficha) {
        concedente = ficha.concedente;
    } else if (campos.concedente_id) {
        concedente = await concedentesModel.buscar(campos.concedente_id);
        const mesmaDeAntes = atual && Number(atual.concedente_id) === Number(campos.concedente_id);
        if (!concedente || (!concedente.ativo && !mesmaDeAntes)) {
            errar('concedente', 'Selecione uma concedente ativa. O cadastro de concedentes é feito pelo setor de estágios.');
            concedente = null;
        }
    } else if (exigir) {
        errar('concedente', 'Selecione a empresa ou pessoa concedente. Se ela ainda não estiver na lista, peça o cadastro ao setor de estágios.');
    }

    let atividades = campos.atividades_previstas || '';
    if (!atividades && manter) atividades = atual.atividades_previstas || '';
    if (exigir || campos.atividades_previstas) {
        if (atividades.length < MINIMO_ATIVIDADES) {
            errar('concedente', `Descreva as atividades previstas com tarefas específicas (pelo menos ${MINIMO_ATIVIDADES} caracteres).`);
        }
    }

    let obrigatorio = campos.tipo_estagio ? campos.tipo_estagio === 'obrigatorio' : null;
    if (obrigatorio === null && manter) obrigatorio = atual.estagio_obrigatorio ?? null;
    if (obrigatorio === null && exigir) errar('concedente', 'Informe se o estágio é obrigatório ou não obrigatório.');
    const remunerado = campos.remunerado === 'on';
    if (!ficha && obrigatorio && remunerado && !atual?.ficha_cadastro) errar('concedente', 'Estágio obrigatório não é remunerado. Desmarque "Estágio remunerado" ou escolha "Não obrigatório".');

    // CPF do supervisor: fica no cadastro do supervisor e vale para os próximos estágios
    let supervisorCpf = null;
    if (supervisorId) {
        const informado = (campos.supervisor_cpf || '').replace(/\D/g, '');
        if (informado) {
            const documento = lerDocumento(informado);
            if (documento.tipo !== 'cpf' || !documento.valido) errar('concedente', 'O CPF do supervisor não é válido. Confira os números.');
            else supervisorCpf = documento.digitos;
        } else if (exigir) {
            const supervisor = await professoresModel.buscarPorUsuarioId(supervisorId);
            if (!supervisor || !supervisor.cpf) errar('concedente', 'Informe o CPF do supervisor.');
        }
    }

    return {
        erros,
        valores: {
            anoCurso,
            auxilioEstudantil: campos.auxilio_estudantil === 'on',
            concedenteId: concedente ? concedente.id : (manter ? atual.concedente_id || null : null),
            // a empresa das fichas é o nome da concedente; sem concedente, fica a atual
            empresa: concedente ? concedente.nome : (ficha ? ficha.nome : manter ? atual.empresa || '' : ''),
            atividadesPrevistas: atividades || null,
            estagioObrigatorio: obrigatorio,
            remunerado: ficha ? ficha.remunerado : obrigatorio && !atual?.ficha_cadastro ? false : remunerado,
            supervisorCpf,
        },
    };
}

module.exports = {
    ANOS_CURSO, TIPOS_ESTAGIO, LIMITE_ATIVIDADES, MINIMO_ATIVIDADES,
    rotuloAno, lerCampos, camposDoAluno, validarDadosEstagio,
};
