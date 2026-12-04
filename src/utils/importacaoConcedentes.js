// Importação de concedentes a partir de um CSV: duas colunas, nome e CPF/CNPJ.
// A análise não grava nada: devolve, linha a linha, o que será feito, para o
// setor de estágios conferir antes de confirmar.
const { lerCsv } = require('./csv');
const { lerDocumento, formatarDocumento } = require('./documento');

const LIMITE_LINHAS = 2000;
const COLUNA_NOME = /^(nome|raz[aã]o\s*social|empresa|concedente|nome\s*da\s*(empresa|concedente))$/i;
const COLUNA_DOCUMENTO = /^(cpf|cnpj|cpf\s*\/\s*cnpj|cnpj\s*\/\s*cpf|cpf_cnpj|cnpj_cpf|documento|cpf\s*ou\s*cnpj|cnpj\s*ou\s*cpf)$/i;

// Acha as colunas pelo cabeçalho. Sem cabeçalho reconhecido, aceita duas colunas
// na ordem nome; documento (a primeira linha já é de dados).
function localizarColunas(linhas) {
    const cabecalho = linhas[0] || [];
    const nome = cabecalho.findIndex((c) => COLUNA_NOME.test(c));
    const documento = cabecalho.findIndex((c) => COLUNA_DOCUMENTO.test(c));
    if (nome >= 0 && documento >= 0) return { nome, documento, inicio: 1 };
    if (cabecalho.length >= 2 && lerDocumento(cabecalho[1]).tipo) return { nome: 0, documento: 1, inicio: 0 };
    return null;
}

// existentes: Map(documento → { id, nome }) das concedentes já cadastradas.
function analisar(conteudo, existentes, { atualizarNomes = false } = {}) {
    const linhas = lerCsv(conteudo);
    if (!linhas.length) return { erro: 'O arquivo está vazio.' };
    const colunas = localizarColunas(linhas);
    if (!colunas) {
        return { erro: 'Não encontrei as colunas. Use um cabeçalho com "nome" e "cpf_cnpj" (veja o modelo), com uma concedente por linha.' };
    }
    const dados = linhas.slice(colunas.inicio);
    if (dados.length > LIMITE_LINHAS) {
        return { erro: `O arquivo tem ${dados.length} concedentes; importe no máximo ${LIMITE_LINHAS} de cada vez.` };
    }

    const vistos = new Map();
    const resultado = dados.map((campos, i) => {
        const numero = i + colunas.inicio + 1; // linha do arquivo, contando o cabeçalho
        const nome = String(campos[colunas.nome] || '').replace(/\s+/g, ' ').slice(0, 200);
        const informado = String(campos[colunas.documento] || '');
        const documento = lerDocumento(informado);
        const linha = { numero, nome, documento: informado, digitos: documento.digitos, tipo: documento.tipo };
        if (nome.length < 2) return { ...linha, situacao: 'erro', mensagem: 'Nome ausente.' };
        if (!documento.tipo) return { ...linha, situacao: 'erro', mensagem: 'Informe CPF (11 números) ou CNPJ (14 números).' };
        if (!documento.valido) return { ...linha, situacao: 'erro', mensagem: `${documento.tipo.toUpperCase()} inválido.` };
        linha.documento = formatarDocumento(documento.digitos);
        if (vistos.has(documento.digitos)) {
            return { ...linha, situacao: 'erro', mensagem: `Repetido no arquivo (linha ${vistos.get(documento.digitos)}).` };
        }
        vistos.set(documento.digitos, numero);
        const existente = existentes.get(documento.digitos);
        if (!existente) return { ...linha, situacao: 'nova' };
        if (atualizarNomes && existente.nome !== nome) {
            return { ...linha, situacao: 'atualizar', id: existente.id, mensagem: `Nome atual: ${existente.nome}` };
        }
        return { ...linha, situacao: 'existente', mensagem: existente.nome === nome ? 'Já cadastrada.' : `Já cadastrada como "${existente.nome}".` };
    });

    const contar = (situacao) => resultado.filter((l) => l.situacao === situacao).length;
    return {
        linhas: resultado,
        resumo: { total: resultado.length, novas: contar('nova'), atualizar: contar('atualizar'), existentes: contar('existente'), erros: contar('erro') },
    };
}

// Modelo para baixar: cabeçalho e dois exemplos (uma empresa e uma pessoa física).
const MODELO_CSV = '﻿nome;cpf_cnpj\r\nAgro Vale Ltda;11.222.333/0001-81\r\nMaria da Silva (produtora rural);529.982.247-25\r\n';

module.exports = { analisar, localizarColunas, LIMITE_LINHAS, MODELO_CSV };
