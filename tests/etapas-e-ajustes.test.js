// Ajustes de dezembro: só o orientador agenda a banca (mesmo quem também é
// supervisor), e-mail do supervisor direto para a FAC, média na tela da FAC e
// etapas do estágio na tela do estudante para quem orienta ou supervisiona.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { montarMensagens } = require('../src/services/avisoConclusao');

let amb;
const { orientadora, supervisor, externo, servidora, outroProfessor, ana, bruno } = PESSOAS;
const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const tela = async (id, como, aba = '') => (await amb.pedir(`/professor/aluno/${id}${aba ? `?aba=${aba}` : ''}`, { como })).text();
const concluirAna = () => amb.sql("UPDATE alunos SET status = 'concluido' WHERE usuario_id = $1", [ana]);
// a banca só é agendada com o relatório de estágio aprovado
const aprovarRelatorioDaAna = () => amb.sql("INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados) VALUES ($1, 0, 'escrito', 'aprovado', '{}')", [ana]);
const agendar = (como) => amb.pedir(`/professor/aluno/${ana}/banca`, { como, corpo: {
    data: amanha, hora_inicio: '14:00', hora_fim: '15:00', sala: 'Sala 12', link_reuniao: '', observacoes: '',
    avaliador_1_id: String(outroProfessor), avaliador_2_id: String(PESSOAS.semNome), versao: '0',
} });

test('banca: o supervisor que também orienta outros estudantes não agenda a banca de quem supervisiona', async () => {
    await concluirAna();
    // Saulo supervisiona a Ana e tem o papel de orientador (de outros estudantes)
    const papeis = (await amb.sql('SELECT papel_orientador FROM professores WHERE usuario_id = $1', [supervisor]))[0];
    assert.equal(papeis.papel_orientador, true);

    // sem banca marcada, a aba Fichas do supervisor nem mostra o agendamento
    assert.doesNotMatch(await tela(ana, supervisor, 'fichas'), new RegExp(`href="/professor/aluno/${ana}/banca"`));
    assert.equal((await agendar(supervisor)).status, 403);
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM bancas WHERE aluno_id = $1', [ana]))[0].n, 0);

    // sem o relatório aprovado, nem o orientador agenda
    assert.equal((await agendar(orientadora)).status, 422);
    assert.match(await (await amb.pedir(`/professor/aluno/${ana}/banca`, { como: orientadora })).text(), /só pode ser agendada com o relatório de estágio aprovado/);
    const agendaSemRelatorio = await (await amb.pedir('/professor/bancas', { como: orientadora })).text();
    assert.match(agendaSemRelatorio, /aguardam? o relatório aprovado para agendar a banca/);
    assert.doesNotMatch(agendaSemRelatorio, /Estudante com o relatório aprovado/);
    await aprovarRelatorioDaAna();

    // o orientador agenda; depois o supervisor só consulta
    assert.match(await tela(ana, orientadora, 'fichas'), new RegExp(`href="/professor/aluno/${ana}/banca" class="btn btn-secondary btn-sm"><svg[\\s\\S]*?</svg> Agendar</a>`));
    assert.equal((await agendar(orientadora)).status, 302);
    const fichasSupervisor = await tela(ana, supervisor, 'fichas');
    assert.match(fichasSupervisor, /Marcada para/);
    assert.match(fichasSupervisor, /Consultar<\/a>/);
    assert.doesNotMatch(fichasSupervisor, /Agendar<\/a>|Ver \/ remarcar/);
    assert.doesNotMatch(await (await amb.pedir(`/professor/aluno/${ana}/banca`, { como: supervisor })).text(), /Confirmar agendamento|Salvar alterações/);

    // agenda: "Gerenciar" só para o orientador
    assert.match(await (await amb.pedir('/professor/bancas', { como: orientadora })).text(), /banca">Gerenciar<\/a>/);
    const agendaSupervisor = await (await amb.pedir('/professor/bancas', { como: supervisor })).text();
    assert.match(agendaSupervisor, /banca">Detalhes<\/a>/);
    assert.doesNotMatch(agendaSupervisor, /Gerenciar/);
});

test('e-mail de horas cumpridas: o supervisor vai direto para a FAC; o orientador, para a aba Fichas', () => {
    const mensagens = montarMensagens({
        aluno_id: 7, aluno_nome: 'Ana', aluno_email: 'ana@x.test', carga_horaria: 60,
        orientador_nome: 'Olga', orientador_email: 'olga@x.test', supervisor_nome: 'Saulo', supervisor_email: 'saulo@x.test',
    }, 'https://x.test');
    const doSupervisor = mensagens.find((m) => m.papel === 'supervisor');
    assert.match(doSupervisor.html, /href="https:\/\/x\.test\/professor\/aluno\/7\/fac"[^>]*>Preencher a FAC<\/a>/);
    assert.match(doSupervisor.text, /https:\/\/x\.test\/professor\/aluno\/7\/fac\n/);
    assert.match(mensagens.find((m) => m.papel === 'orientador').text, /https:\/\/x\.test\/professor\/aluno\/7\?aba=fichas/);
});

test('FAC: a tela mostra a média, calculada como no PDF', async () => {
    // Bruno: horas cumpridas, supervisionado pela Elisa (externa)
    const vazia = await (await amb.pedir(`/professor/aluno/${bruno}/fac`, { como: externo })).text();
    assert.match(vazia, /Média <span id="fac-media-tipo">parcial<\/span>: <strong id="fac-media">—<\/strong>/);
    assert.match(vazia, /0 de 10 notas preenchidas/);
    assert.match(vazia, /data-fac-nota/);
    // local e data não são pedidos: Videira e a data de hoje
    assert.doesNotMatch(vazia, /name="local_assinatura"|name="data_assinatura"/);
    assert.match(vazia, /Local e data:<\/strong> Videira, \d{2}\/\d{2}\/\d{4}/);

    // com parte das notas, a média parcial aparece
    await amb.sql(`INSERT INTO fichas_rascunhos (aluno_id, tipo, dados) VALUES ($1, 'FAC', $2)`, [bruno, JSON.stringify({ notas: ['8', '9', '', '', '', '', '', '', '', ''] })]);
    const parcial = await (await amb.pedir(`/professor/aluno/${bruno}/fac`, { como: externo })).text();
    assert.match(parcial, /parcial<\/span>: <strong id="fac-media">8,5<\/strong>/);
    assert.match(parcial, /2 de 10 notas preenchidas/);
    await amb.sql(`DELETE FROM fichas_rascunhos WHERE aluno_id = $1`, [bruno]);

    await amb.sql(`INSERT INTO fichas_rascunhos (aluno_id, tipo, dados) VALUES ($1, 'FAC', $2)`,
        [bruno, JSON.stringify({ notas: ['8.55', '7', '9', '10', '6.25', '8', '8', '8', '8', '8'] })]);
    const preenchida = await (await amb.pedir(`/professor/aluno/${bruno}/fac`, { como: externo })).text();
    assert.match(preenchida, /final<\/span>: <strong id="fac-media">8,1<\/strong>/);
    assert.equal(require('../src/utils/fac').mediaFac([8.55, 7, 9, 10, 6.25, 8, 8, 8, 8, 8]), 8.1);
});

test('etapas do estágio: orientador e supervisor veem o que foi feito, o que falta e as fichas de cada etapa', async () => {
    await concluirAna();
    await amb.sql(`INSERT INTO facs (aluno_id, supervisor_id, supervisor_nome, empresa, curso, periodo, notas, atividades, local_assinatura, data_assinatura)
        SELECT $1, $2, 'Saulo', 'Agro Vale', curso, 'out', '[8,8,8,8,8,8,8,8,8,8]', 'x', 'Videira', '2026-11-20' FROM alunos WHERE usuario_id = $1`, [ana, supervisor]);

    const doOrientador = await tela(ana, orientadora);
    assert.match(doOrientador, /Etapas do estágio/);
    assert.match(doOrientador, /3 de 9 concluídas/); // cadastro, horas e FAC
    assert.match(doOrientador, /<strong>Relatório<\/strong>[\s\S]*?Aguardando o estudante/);
    assert.match(doOrientador, new RegExp(`href="/professor/aluno/${ana}/fac/pdf"`));
    assert.match(doOrientador, new RegExp(`href="/professor/aluno/${ana}/ficha-acompanhamento"`));
    // a próxima etapa (FAA) é a atual; a FAPO tem o atalho para o orientador preencher
    assert.match(doOrientador, /etapa etapa-atual" aria-current="step">[\s\S]*?<strong>FAA<\/strong>/);
    assert.match(doOrientador, new RegExp(`href="/professor/aluno/${ana}/fapo"`));
    assert.match(doOrientador, /Média 8,0/);

    // o supervisor interno vê a trilha toda, mas não os atalhos do orientador
    const doSupervisor = await tela(ana, supervisor);
    assert.match(doSupervisor, /Ata da banca/);
    assert.match(doSupervisor, /Ata no SIPAC/);
    assert.doesNotMatch(doSupervisor, new RegExp(`href="/professor/aluno/${ana}/fapo`));
    assert.match(doSupervisor, new RegExp(`href="/professor/aluno/${ana}/fac"`)); // revisar a própria FAC
});

test('etapas para o supervisor externo: só o que lhe cabe, sem FAA, FAPO, banca nem ata', async () => {
    const html = await tela(bruno, externo);
    assert.match(html, /Etapas do estágio/);
    assert.match(html, /Estágio encerrado/);
    assert.doesNotMatch(html, /FAA|FAPO|Ata da banca|Ata no SIPAC|\/banca|\/fare|\/faa\/pdf/);
});
