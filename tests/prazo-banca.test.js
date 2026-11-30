// Prazo da banca: 60 dias depois de cumprir as horas. A data do término é
// registrada pelo banco; o Acompanhamento mostra os dias e o e-mail dos 30 dias
// sem banca vai ao estudante e ao orientador uma vez por estágio.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const atividades = require('../src/models/atividades');
const { executar, montarMensagens } = require('../src/scripts/avisarPrazoBanca');
const { usarConfiguracaoEmail } = require('../src/services/avisoConclusao');

let amb;
let enviados;
let falhaSmtp;
const { orientadora, supervisor, servidora, ana } = PESSOAS;
const quieto = { log() {}, error() {} };
const configurarEmail = () => ({
    urlAplicacao: 'https://estagios.example.test', remetente: 'estagios@example.test',
    transporte: { async sendMail(m) { if (falhaSmtp) throw falhaSmtp; enviados.push(m); return { rejected: [] }; } },
});

before(async () => {
    amb = await criarAmbiente();
    usarConfiguracaoEmail(configurarEmail); // aviso de conclusão das horas, disparado na validação
});
beforeEach(async () => { await amb.semear(); enviados = []; falhaSmtp = null; });
after(async () => { usarConfiguracaoEmail(null); await amb.fechar(); });

const terminouHa = (dias) => amb.sql(
    `UPDATE alunos SET status = 'concluido', horas_cumpridas_em = NOW() - ($2 || ' days')::interval WHERE usuario_id = $1`,
    [ana, String(dias)]);
const rodar = () => executar({ configurarEmail, logger: quieto });
const coluna = async (nome) => (await amb.sql(`SELECT ${nome} FROM alunos WHERE usuario_id = $1`, [ana]))[0][nome];

test('o banco registra quando as horas foram cumpridas e limpa se o estágio volta a andar', async () => {
    await amb.sql('UPDATE alunos SET carga_horaria = 2 WHERE usuario_id = $1', [ana]);
    assert.equal(await coluna('horas_cumpridas_em'), null);
    const a = await atividades.criar({ alunoId: ana, data: '2026-11-10', horaInicio: '08:00', horaFim: '10:00', horas: 2, descricao: 'Ensaio' });
    await amb.pedir(`/professor/aluno/${ana}/atividade/${a.id}/validar`, { como: supervisor, corpo: {} });
    assert.ok(await coluna('horas_cumpridas_em'));
    await amb.pedir(`/professor/aluno/${ana}/atividade/${a.id}/invalidar`, { como: supervisor, corpo: {} });
    assert.equal(await coluna('horas_cumpridas_em'), null);
});

test('Acompanhamento mostra os dias desde o término e destaca o prazo de 60 dias vencido', async () => {
    await terminouHa(12);
    let html = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.match(html, /Terminou há 12 dias e ainda não apresentou à banca \(faltam 48 dias do prazo de 60\)/);
    assert.match(html, /Horas cumpridas em/);

    await terminouHa(75);
    html = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.match(html, /Terminou há 75 dias sem apresentar à banca: prazo de 60 dias vencido há 15 dias/);
    assert.match(html, /class="pendencia-vencida"/);
    assert.match(html, /acomp-pendencias acomp-pendencias-vencida/);

    // banca realizada: já apresentou, mesmo que a ata ainda não tenha encerrado o estágio
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala, situacao, atualizado_por)
        VALUES ($1, $2, $3, $4, '2026-11-01', '09:00', '10:00', 'Sala 1', 'realizada', $2)`, [ana, orientadora, supervisor, PESSOAS.outroProfessor]);
    html = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    const janelaDaAna = new RegExp(`<dialog class="modal" id="detalhes-${ana}"[\\s\\S]*?</dialog>`).exec(html)?.[0] || '';
    assert.match(janelaDaAna, /Ana Andrade/);
    assert.doesNotMatch(janelaDaAna, /ainda não apresentou|sem apresentar à banca/);
});

test('aos 30 dias sem banca, estudante e orientador recebem o aviso uma vez', async () => {
    await terminouHa(29);
    assert.deepEqual(await rodar(), { enviados: 0, falhas: 0 });

    await terminouHa(31);
    assert.deepEqual(await rodar(), { enviados: 1, falhas: 0 });
    assert.deepEqual(enviados.map((m) => m.to.address).sort(), ['ana@estudante.test', 'orientadora@ifc.edu.br']);
    const doEstudante = enviados.find((m) => m.to.address === 'ana@estudante.test');
    assert.match(doEstudante.text, /terminou as horas do estágio há 31 dias/);
    assert.match(doEstudante.text, /faltam 29 dias/);
    assert.match(doEstudante.text, /não precisa ser respondido/);
    const doOrientador = enviados.find((m) => m.to.address === 'orientadora@ifc.edu.br');
    assert.match(doOrientador.text, new RegExp(`/professor/aluno/${ana}/banca`));

    // não repete
    assert.deepEqual(await rodar(), { enviados: 0, falhas: 0 });
    assert.equal(enviados.length, 2);
});

test('banca marcada, estágio encerrado ou arquivado não recebem o aviso', async () => {
    await terminouHa(40);
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala, situacao, atualizado_por)
        VALUES ($1, $2, $3, $4, '2030-01-10', '09:00', '10:00', 'Sala 1', 'agendada', $2)`, [ana, orientadora, supervisor, PESSOAS.outroProfessor]);
    assert.equal((await rodar()).enviados, 0);
    // banca cancelada volta a contar
    await amb.sql("UPDATE bancas SET situacao = 'cancelada' WHERE aluno_id = $1", [ana]);
    await amb.sql('UPDATE alunos SET arquivado = true WHERE usuario_id = $1', [ana]);
    assert.equal((await rodar()).enviados, 0);
    await amb.sql('UPDATE alunos SET arquivado = false, encerrado_em = NOW() WHERE usuario_id = $1', [ana]);
    assert.equal((await rodar()).enviados, 0);
    await amb.sql('UPDATE alunos SET encerrado_em = NULL WHERE usuario_id = $1', [ana]);
    assert.equal((await rodar()).enviados, 1);
});

test('falha no SMTP deixa o aviso pendente para a próxima execução', async () => {
    await terminouHa(35);
    falhaSmtp = new Error('SMTP fora do ar');
    assert.deepEqual(await rodar(), { enviados: 0, falhas: 1 });
    falhaSmtp = null;
    assert.deepEqual(await rodar(), { enviados: 1, falhas: 0 });
});

test('prazo vencido: o e-mail diz que o prazo terminou', () => {
    const [m] = montarMensagens({ aluno_id: 1, aluno_nome: 'Ana', aluno_email: 'a@x.test', dias_desde_termino: 70, prazo_banca: '2026-11-01' }, 'https://x.test');
    assert.match(m.text, /O prazo de 60 dias para a apresentação à banca terminou em 01\/11\/2026/);
});
