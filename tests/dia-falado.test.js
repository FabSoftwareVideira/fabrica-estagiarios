const { test } = require('node:test');
const assert = require('node:assert/strict');
const { diaFalado } = require('../src/utils/diaFalado');

const HOJE = '2026-12-09'; // quarta-feira
const CASOS = {
    'Hoje eu podei videiras': '2026-12-09',
    'Ontem trabalhei das oito ao meio-dia': '2026-12-08',
    'anteontem fiz a rega': '2026-12-07',
    'Segunda-feira, da uma às cinco, instalei tomadas': '2026-12-07',
    'Na segunda instalei tomadas': '2026-12-07',
    'Na sexta das 13 às 17 fiz vacinação': '2026-12-04',
    'Sábado de manhã colhi uva': '2026-12-05',
    'Na quarta fiz relatórios': '2026-12-09',
    'Quarta passada fiz relatórios': '2026-12-02',
    'Quarta da semana passada configurei roteador': '2026-12-02',
    'Terça-feira da semana passada': '2026-12-01',
    'Dia 3 de novembro fiz manutenção': '2026-11-03',
    'No dia vinte e cinco atendi clientes': '2026-11-25',
    'dia 04/12 limpei o estoque': '2026-12-04',
    'dia primeiro de dezembro': '2026-12-01',
    'Dia 15 de dezembro': '2025-12-15',
    'segunda-feira, dia 7, fiz a rega': '2026-12-07',
};

test('dia falado: a ocorrência mais recente, até hoje', () => {
    for (const [fala, data] of Object.entries(CASOS)) assert.deepEqual(diaFalado(fala, HOJE), { citou: true, data }, fala);
    assert.equal(diaFalado('dia 30 fiz a rega', '2027-01-05').data, '2026-12-30');
});

test('dia falado: na dúvida, não escolhe', () => {
    for (const fala of ['Ontem e hoje fiz a rega', 'No domingo colhi uva', 'dia 31 de novembro', 'dia 45', 'montei a segunda máquina', 'Segunda-feira, dia 8, fiz a rega']) {
        assert.deepEqual(diaFalado(fala, HOJE), { citou: true, data: '' }, fala);
    }
    for (const fala of ['Formatei três computadores', 'Trabalhei quatro horas no site', 'fiz o controle do dia a dia', 'trabalhei até meio-dia']) {
        assert.deepEqual(diaFalado(fala, HOJE), { citou: false, data: '' }, fala);
    }
});
