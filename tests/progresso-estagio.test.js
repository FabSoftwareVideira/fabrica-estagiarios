const { test } = require('node:test');
const assert = require('node:assert/strict');
const { conquistas, previsaoTermino } = require('../src/utils/progressoEstagio');

const feitos = (dados) => conquistas({ atividades: [], cargaHoraria: 100, ...dados }).marcos.filter((m) => m.feito).length;
const atividade = (data, horas = 4, status_validacao = 'validada') => ({ data, horas, status_validacao });
const prever = (atividades, extra, hoje = '2026-03-14') => previsaoTermino({
    atividades, horasRealizadas: 14, horasPendentes: 0, cargaHoraria: 28, ...extra,
}, hoje);
// 14 horas em 14 dias: uma hora por dia
const DUAS_SEMANAS = [atividade('2026-03-01', 5), atividade('2026-03-08', 5), atividade('2026-03-14', 4)];

test('conquistas: a primeira atividade conta ao registrar; as demais, pelas horas validadas', () => {
    assert.equal(feitos({ horasRealizadas: 0 }), 0);
    assert.equal(conquistas({ horasRealizadas: 0, cargaHoraria: 100, atividades: [] }).mensagem, null);
    assert.equal(feitos({ horasRealizadas: 0, atividades: [atividade('2026-03-01')] }), 1);
    assert.equal(feitos({ horasRealizadas: 24.9 }), 1);
    assert.equal(feitos({ horasRealizadas: 25 }), 2);
    assert.equal(feitos({ horasRealizadas: 99.9 }), 4);
    assert.equal(feitos({ horasRealizadas: 100 }), 5);
    assert.match(conquistas({ horasRealizadas: 50, cargaHoraria: 100, atividades: [] }).mensagem, /metade/);
});

test('previsão: usa o ritmo registrado, desconta as horas pendentes e ignora as invalidadas', () => {
    assert.equal(prever(DUAS_SEMANAS), '28 de março');
    assert.equal(prever(DUAS_SEMANAS, { horasPendentes: 7 }), '21 de março');
    assert.equal(prever([...DUAS_SEMANAS, atividade('2026-03-10', 6, 'invalidada')]), '28 de março');
    assert.equal(prever(DUAS_SEMANAS, { cargaHoraria: 350 }), '13 de fevereiro de 2027');
});

test('previsão: só vale o ritmo das últimas 8 semanas', () => {
    // muito no começo, depois uma hora por dia nas últimas 8 semanas
    const registros = [atividade('2025-06-02', 600), atividade('2026-02-01', 28), atividade('2026-03-01', 28)];
    assert.equal(prever(registros), '28 de março');
});

test('previsão: sem data quando não dá para estimar', () => {
    assert.equal(prever([]), null);
    assert.equal(prever(DUAS_SEMANAS.slice(1)), null); // poucas atividades
    assert.equal(prever([atividade('2026-03-10'), atividade('2026-03-11'), atividade('2026-03-12')]), null); // começou há pouco
    assert.equal(prever(DUAS_SEMANAS, { horasPendentes: 14 }), null); // já completou
    assert.equal(prever(DUAS_SEMANAS, {}, '2026-12-01'), null); // parado há meses
    assert.equal(prever(DUAS_SEMANAS, { cargaHoraria: 5000 }), null);
});
