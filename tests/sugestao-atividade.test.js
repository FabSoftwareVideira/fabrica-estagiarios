const { test } = require('node:test');
const assert = require('node:assert/strict');
const { diaSugerido, horarioSugerido, descricoesRecentes } = require('../src/utils/sugestaoAtividade');

// segunda, quarta e sexta à tarde; 11/11/2026 é uma quarta-feira
const TARDE = { inicio: '13:00', fim: '17:00' };
const ESCALA = { 1: TARDE, 3: TARDE, 5: TARDE };
const QUARTA = new Date(2026, 10, 11, 18, 0);
const em = (...datas) => datas.map((data) => ({ data }));

test('dia sugerido: segue a escala a partir do último registro', () => {
    assert.equal(diaSugerido(ESCALA, em('2026-11-04'), QUARTA), '2026-11-06');
    assert.equal(diaSugerido(ESCALA, em('2026-11-06', '2026-11-04'), QUARTA), '2026-11-09');
    // faltou na segunda e registrou a terça: a segunda não volta
    assert.equal(diaSugerido(ESCALA, em('2026-11-10', '2026-11-06'), QUARTA), '2026-11-11');
    assert.equal(diaSugerido(ESCALA, em('2026-11-11'), QUARTA), '');
});

test('dia sugerido: hoje só depois do início do horário planejado', () => {
    assert.equal(diaSugerido(ESCALA, em('2026-11-09'), new Date(2026, 10, 11, 12, 59)), '');
    assert.equal(diaSugerido(ESCALA, em('2026-11-09'), new Date(2026, 10, 11, 13, 0)), '2026-11-11');
});

test('dia sugerido: primeiro registro só sugere hoje; depois de uma pausa longa, o dia mais novo', () => {
    assert.equal(diaSugerido(ESCALA, [], QUARTA), '2026-11-11');
    assert.equal(diaSugerido(ESCALA, [], new Date(2026, 10, 12, 18, 0)), '');
    assert.equal(diaSugerido(ESCALA, em('2026-07-01'), new Date(2026, 10, 12, 18, 0)), '2026-11-11');
    assert.equal(diaSugerido({}, em('2026-11-04'), QUARTA), '');
});

test('horário sugerido: o da escala, se o dia ainda não tem atividade', () => {
    assert.deepEqual(horarioSugerido('2026-11-11', ESCALA, []), { hora_inicio: '13:00', hora_fim: '17:00' });
    assert.equal(horarioSugerido('2026-11-12', ESCALA, []), null);
    assert.equal(horarioSugerido('2026-11-11', ESCALA, em('2026-11-11')), null);
});

test('descrições recentes: até quatro, sem repetir e sem as invalidadas', () => {
    const lista = ['Poda', 'poda ', 'Recusada', 'Rega', 'Colheita', 'Plantio', 'Adubação']
        .map((descricao) => ({ descricao, status_validacao: descricao === 'Recusada' ? 'invalidada' : 'validada' }));
    assert.deepEqual(descricoesRecentes(lista), ['Poda', 'Rega', 'Colheita', 'Plantio']);
});

test('agora em Brasília não depende do fuso do servidor', () => {
    const { agoraEmBrasilia, dataLocalIso } = require('../src/utils/datas');
    const agora = agoraEmBrasilia(new Date('2026-11-12T01:30:00Z')); // 22h30 do dia 11
    assert.equal(dataLocalIso(agora), '2026-11-11');
    assert.equal(agora.getHours(), 22);
});
