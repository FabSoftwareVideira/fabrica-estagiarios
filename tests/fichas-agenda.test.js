// Telas Fichas (uma célula por documento) e Agenda de bancas (abas, grupos por
// período e bancas que já ocorreram sem a ata).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { celulasDoEstudante } = require('../src/utils/fichasProfessor');
const { agruparAgenda, bancasSemAta } = require('../src/utils/agendaBancas');

let amb;
const { orientadora, supervisor, outroProfessor, bruno, davi } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const fichas = async (consulta = '') => (await amb.pedir(`/professor/fichas${consulta}`, { como: orientadora })).text();
const agenda = async (como, consulta = '') => (await amb.pedir(`/professor/bancas${consulta}`, { como })).text();
const celula = (html, doc, nome) => (html.match(new RegExp(`aria-label="${doc} de ${nome}: ([^"]+)"`)) || [])[1];
const banca = (alunoId, dias, sala) => amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala)
    VALUES ($1, $2, $3, $4, CURRENT_DATE + $5::int, '14:00', '15:00', $6::varchar)`, [alunoId, orientadora, supervisor, outroProfessor, dias, sala]);
const aprovarRelatorio = (alunoId) => amb.sql(`INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, enviado_em, avaliado_em)
    SELECT usuario_id, versao_estagio, 'escrito', 'aprovado', NOW(), NOW() FROM alunos WHERE usuario_id = $1`, [alunoId]);

test('fichas: cada documento diz de quem é a vez', async () => {
    let html = await fichas();
    // Bruno cumpriu as horas: FAC com o supervisor externo, FAA e relatório com ele, FAPO com a orientadora
    assert.equal(celula(html, 'FAPO', 'Bruno Brito'), 'Preencher');
    assert.match(html, /<span class="ficha-selo ficha-aguardando">Com o supervisor<\/span>/);
    assert.match(html, /<span class="ficha-selo ficha-aguardando">Com o estudante<\/span>/);
    // sem relatório aprovado, a banca ainda não se agenda
    assert.doesNotMatch(html, /Agendar banca/);

    await aprovarRelatorio(bruno);
    html = await fichas();
    assert.equal(celula(html, 'Relatório', 'Bruno Brito'), 'Aprovado');
    assert.equal(celula(html, 'Ata', 'Bruno Brito'), 'Agendar banca');

    await banca(bruno, 5, 'Sala 1');
    assert.match(celula(await fichas(), 'Ata', 'Bruno Brito'), /^Banca em \d{2}\/\d{2}\/\d{4}$/);
    await amb.sql('UPDATE bancas SET data = CURRENT_DATE - 1 WHERE aluno_id = $1', [bruno]);
    assert.equal(celula(await fichas(), 'Ata', 'Bruno Brito'), 'Preencher');

    // encerrados: PDFs e o SIPAC
    html = await fichas('?aba=encerrados');
    assert.equal(celula(html, 'Ata', 'Davi Dias'), 'PDF');
    assert.equal(celula(html, 'SIPAC', 'Davi Dias'), 'Publicar');
    assert.match(html, new RegExp(`href="/professor/aluno/${davi}/fare/pdf"`));
});

test('fichas: quem só supervisiona vê apenas a FAC', () => {
    const e = { usuario_id: 1, orientador_id: 9, supervisor_id: 5, status: 'concluido', tem_fac: false };
    assert.deepEqual(Object.keys(celulasDoEstudante(e, 5)), ['fac']);
    assert.equal(celulasDoEstudante(e, 5).fac.rotulo, 'Preencher');
    assert.equal(celulasDoEstudante({ ...e, tem_fac: true, encerrado_em: '2026-01-01' }, 5).fac.href, '/professor/aluno/1/fac/pdf');
});

test('agenda: abre em "Minhas bancas", agrupa por período e destaca a ata pendente', async () => {
    await aprovarRelatorio(bruno);
    await banca(bruno, 0, 'Sala Hoje');
    let html = await agenda(orientadora);
    assert.match(html, /aria-current="page">Minhas bancas/);
    assert.match(html, /id="grupo-hoje">Hoje/);
    assert.match(html, /Sala Hoje/);

    await amb.sql('UPDATE bancas SET data = CURRENT_DATE - 2 WHERE aluno_id = $1', [bruno]);
    html = await agenda(orientadora);
    assert.match(html, /Uma banca já ocorreu e aguarda a ata/);
    assert.match(html, new RegExp(`href="/professor/aluno/${bruno}/fare">.*Preencher a ata`));
    // o avaliador não recebe o destaque: a ata é do orientador
    assert.doesNotMatch(await agenda(supervisor), /aguarda a ata/);
});

test('agenda: grupos na ordem do tempo e bancas vencidas só do orientador', () => {
    const hoje = '2026-12-10';
    const grupos = agruparAgenda([
        { data: '2026-12-01' }, { data: '2026-12-05' }, { data: '2026-12-10' }, { data: '2026-12-17' }, { data: '2026-12-18' },
    ], hoje);
    assert.deepEqual(grupos.map((g) => [g.chave, g.bancas.map((b) => b.data)]), [
        ['hoje', ['2026-12-10']], ['semana', ['2026-12-17']], ['depois', ['2026-12-18']], ['anteriores', ['2026-12-05', '2026-12-01']],
    ]);
    assert.equal(grupos[0].bancas[0].diaSemana, 'quinta');
    const vencidas = bancasSemAta([
        { data: '2026-12-09', orientador_id: 7, situacao: 'agendada' },
        { data: '2026-12-09', orientador_id: 7, situacao: 'cancelada' },
        { data: '2026-12-09', orientador_id: 7, situacao: 'realizada', encerrado_em: '2026-12-09' },
        { data: '2026-12-09', orientador_id: 8, situacao: 'agendada' },
        { data: '2026-12-10', orientador_id: 7, situacao: 'agendada' },
    ], 7, hoje);
    assert.equal(vencidas.length, 1);
});
