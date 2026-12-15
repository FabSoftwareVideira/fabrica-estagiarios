// Supervisor que ainda não tem cadastro: o estudante (ou quem preenche o
// estágio) informa nome, e-mail, função e CPF no próprio formulário. Na aprovação
// do estágio, o sistema cria o supervisor externo e o vincula. Se quem aprova é o
// orientador, o supervisor fica pendente até o setor de estágios aprovar a conta;
// se é o setor ou o administrador, já entra aprovado.
const usuariosModel = require('../models/usuarios');
const professoresModel = require('../models/professores');
const { DOMINIO_PROFESSOR } = require('../config/constants');
const { lerDocumento } = require('./documento');
const { formatarNomeSupervisor, temDoisNomesSupervisor } = require('../public/js/estagio');

const texto = (valor, max) => (typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ').slice(0, max) : '');

// Campos do formulário (vão para o rascunho como estão).
function lerCampos(body) {
    return {
        supervisor_novo: body.supervisor_novo === '1' ? '1' : '',
        supervisor_novo_nome: formatarNomeSupervisor(texto(body.supervisor_novo_nome, 150)),
        supervisor_novo_email: texto(body.supervisor_novo_email, 150).toLowerCase(),
        supervisor_novo_funcao: texto(body.supervisor_novo_funcao, 100),
    };
}

// Confere os dados. Devolve { erros, supervisor } com supervisor = { nome, email,
// funcao, cpf, existenteId }; existenteId é a conta de supervisor externo que
// já usa o e-mail e ainda espera aprovação (é reaproveitada, sem criar outra).
async function validar(dados) {
    const erros = [];
    const nome = formatarNomeSupervisor(texto(dados.supervisor_novo_nome, 150));
    const email = dados.supervisor_novo_email || '';
    if (!temDoisNomesSupervisor(nome)) erros.push('Informe o nome completo do supervisor, com pelo menos dois nomes.');
    let existenteId = null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        erros.push('Informe um e-mail válido para o supervisor.');
    } else if (email.endsWith(DOMINIO_PROFESSOR)) {
        erros.push('Supervisor do IFC: escolha o nome em "Professores e servidores". Se não estiver lá, ele precisa entrar no sistema uma vez com a conta do IFC.');
    } else {
        const conta = await usuariosModel.buscarPorEmail(email);
        if (conta) {
            const perfil = conta.tipo === 'professor' ? await professoresModel.buscarPorUsuarioId(conta.id) : null;
            if (perfil && perfil.cargo === 'supervisor' && conta.ativo && perfil.aprovado) {
                erros.push(`O supervisor com este e-mail já tem cadastro: escolha ${conta.nome} na lista.`);
            } else if (perfil && perfil.cargo === 'supervisor' && conta.ativo) {
                existenteId = conta.id;
            } else {
                erros.push('Este e-mail já pertence a outra conta do sistema. Confira o e-mail do supervisor ou procure o setor de estágios.');
            }
        }
    }
    const documento = lerDocumento(dados.supervisor_cpf || '');
    if (!documento.digitos) erros.push('Informe o CPF do supervisor.');
    else if (documento.tipo !== 'cpf' || !documento.valido) erros.push('O CPF do supervisor não é válido. Confira os números.');
    return {
        erros,
        supervisor: erros.length ? null : { nome, email, funcao: dados.supervisor_novo_funcao || '', cpf: documento.digitos, existenteId },
    };
}

// Cria (ou reaproveita) a conta do supervisor externo e devolve { id, pendente }.
// aprovar: quem aprova o estágio é o setor de estágios ou o administrador.
async function criarOuVincular(supervisor, { empresa = '', aprovar = false } = {}) {
    let id = supervisor.existenteId;
    if (!id) {
        id = await usuariosModel.criarContaAdministrada({
            nome: supervisor.nome, email: supervisor.email, conta: 'supervisor', empresa, funcao: supervisor.funcao, aprovado: aprovar,
        });
    }
    await professoresModel.definirCpf(id, supervisor.cpf);
    if (aprovar) await professoresModel.aprovarSupervisor(id);
    const perfil = await professoresModel.buscarPorUsuarioId(id);
    return { id, pendente: !(perfil && perfil.aprovado) };
}

module.exports = { lerCampos, validar, criarOuVincular };
