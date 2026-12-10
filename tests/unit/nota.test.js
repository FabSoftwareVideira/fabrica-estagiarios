// Notas das fichas: de 0 a 10, com vírgula ou ponto e limite de casas decimais.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lerNota, notaNoCampo, atributosNota } = require('../../src/utils/nota');

test('aceita vírgula ou ponto, de 0 a 10', () => {
    assert.equal(lerNota('8,5'), 8.5);
    assert.equal(lerNota(' 7.5 '), 7.5);
    assert.equal(lerNota('0'), 0);
    assert.equal(lerNota('10'), 10);
    assert.equal(lerNota('10,0'), 10);
    assert.equal(lerNota(9), 9);
    assert.equal(lerNota('8,75', 2), 8.75);
    assert.equal(lerNota('8,50'), 8.5); // zero à direita não conta como casa
});

test('recusa fora da faixa, casas demais e texto', () => {
    for (const valor of ['10,5', '11', '85', '-1', '8,55', '', '  ', 'oito', '8,5,1', '1e1', 'NaN', null, undefined, {}]) {
        assert.equal(lerNota(valor), null, String(valor));
    }
    assert.equal(lerNota('8,755', 2), null);
});

test('mostra com vírgula no campo e descreve a regra', () => {
    assert.equal(notaNoCampo(8.5), '8,5');
    assert.equal(notaNoCampo('7.25'), '7,25');
    assert.equal(notaNoCampo(null), '');
    const atributos = atributosNota(1);
    assert.match(atributos, /inputmode="decimal"/);
    const padrao = new RegExp(`^(?:${atributos.match(/pattern="([^"]+)"/)[1]})$`);
    for (const ok of ['0', '9', '8,5', '8.5', '10', '10,0']) assert.ok(padrao.test(ok), ok);
    for (const ruim of ['10,5', '11', '85', '8,55', '-1']) assert.ok(!padrao.test(ruim), ruim);
});
