// Leitura de CSV e análise da importação de concedentes.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { lerCsv, detectarSeparador, celula } = require('../../src/utils/csv');
const { analisar, LIMITE_LINHAS, MODELO_CSV } = require('../../src/utils/importacaoConcedentes');

describe('leitura de CSV', () => {
    test('separador do Excel em português, BOM, aspas e linhas vazias', () => {
        const texto = '﻿nome;cpf_cnpj\r\n"Silva; Souza & Cia";11.222.333/0001-81\r\n\r\n"Empresa ""Nova""";529.982.247-25\n';
        assert.deepEqual(lerCsv(texto), [
            ['nome', 'cpf_cnpj'],
            ['Silva; Souza & Cia', '11.222.333/0001-81'],
            ['Empresa "Nova"', '529.982.247-25'],
        ]);
    });

    test('vírgula e tabulação também servem; quebra de linha dentro de aspas', () => {
        assert.equal(detectarSeparador('nome,cnpj\na,b'), ',');
        assert.equal(detectarSeparador('nome\tcnpj'), '\t');
        assert.equal(detectarSeparador('só uma coluna'), ';');
        assert.deepEqual(lerCsv('nome,cnpj\n"Linha\ndupla",1'), [['nome', 'cnpj'], ['Linha\ndupla', '1']]);
        assert.deepEqual(lerCsv(''), []);
    });

    test('célula para escrever CSV', () => {
        assert.equal(celula('simples'), 'simples');
        assert.equal(celula('com; ponto e vírgula'), '"com; ponto e vírgula"');
        assert.equal(celula('com "aspas"'), '"com ""aspas"""');
        assert.equal(celula(null), '');
    });
});

describe('análise da importação de concedentes', () => {
    const existentes = new Map([['11222333000181', { id: 7, nome: 'Agro Vale Ltda' }]]);

    test('separa novas, já cadastradas e erros, linha a linha', () => {
        const csv = [
            'Razão social;CNPJ',
            'Agro Vale Ltda;11.222.333/0001-81',
            'Maria Produtora Rural;529.982.247-25',
            'Documento errado;11.222.333/0001-80',
            ';11.444.777/0001-61',
            'Sem documento;123',
            'Repetida;52998224725',
        ].join('\n');
        const { linhas, resumo } = analisar(csv, existentes);
        assert.deepEqual(resumo, { total: 6, novas: 1, atualizar: 0, existentes: 1, erros: 4 });
        assert.deepEqual(linhas.map((l) => [l.numero, l.situacao]), [[2, 'existente'], [3, 'nova'], [4, 'erro'], [5, 'erro'], [6, 'erro'], [7, 'erro']]);
        assert.equal(linhas[1].documento, '529.982.247-25');
        assert.equal(linhas[1].digitos, '52998224725');
        assert.equal(linhas[1].tipo, 'cpf');
        assert.match(linhas[2].mensagem, /CNPJ inválido/);
        assert.match(linhas[3].mensagem, /Nome ausente/);
        assert.match(linhas[4].mensagem, /11 números.*14 números/);
        assert.match(linhas[5].mensagem, /Repetido no arquivo \(linha 3\)/);
    });

    test('nome diferente de uma já cadastrada: ignora, ou atualiza se pedido', () => {
        const csv = 'nome;cpf_cnpj\nAgro Vale S.A.;11222333000181';
        assert.match(analisar(csv, existentes).linhas[0].mensagem, /Já cadastrada como "Agro Vale Ltda"/);
        const comAtualizacao = analisar(csv, existentes, { atualizarNomes: true });
        assert.deepEqual([comAtualizacao.linhas[0].situacao, comAtualizacao.linhas[0].id], ['atualizar', 7]);
        // mesmo nome não precisa atualizar
        assert.equal(analisar('nome;cnpj\nAgro Vale Ltda;11222333000181', existentes, { atualizarNomes: true }).linhas[0].situacao, 'existente');
    });

    test('sem cabeçalho, aceita nome e documento nessa ordem', () => {
        const { linhas } = analisar('Agro Nova;11.444.777/0001-61\nOutra;529.982.247-25', new Map());
        assert.deepEqual(linhas.map((l) => [l.numero, l.situacao]), [[1, 'nova'], [2, 'nova']]);
    });

    test('arquivo vazio, sem colunas reconhecidas ou grande demais', () => {
        assert.match(analisar('', new Map()).erro, /vazio/);
        assert.match(analisar('empresa,telefone\nA,123', new Map()).erro, /Não encontrei as colunas/);
        const grande = ['nome;cnpj', ...Array.from({ length: LIMITE_LINHAS + 1 }, (_, i) => `E${i};1`)].join('\n');
        assert.match(analisar(grande, new Map()).erro, new RegExp(`no máximo ${LIMITE_LINHAS}`));
    });

    test('o modelo para baixar é aceito pela própria importação', () => {
        const { resumo } = analisar(MODELO_CSV, new Map());
        assert.deepEqual(resumo, { total: 2, novas: 2, atualizar: 0, existentes: 0, erros: 0 });
    });
});
