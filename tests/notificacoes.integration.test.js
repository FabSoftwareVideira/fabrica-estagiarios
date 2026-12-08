// Sino de notificações: quem recebe cada aviso, agrupamento, leitura e limites.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const notificacoes = require('../src/services/notificacoes');
const { DO_ESTUDANTE, DA_EQUIPE } = require('../src/config/notificacoes');

let amb;
const { admin, servidora, orientadora, supervisor, externo, externoPendente, outroProfessor, semNome, ana, bruno, carla } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async (t) => {
    t.mock?.method(console, 'error', () => {}); // e-mail não configurado nos testes
    await amb.semear();
});
after(async () => { await amb.fechar(); });

// textos que a pessoa vê, do mais novo para o mais antigo
async function avisosDe(id, filtro = '') {
    const [u] = await amb.sql('SELECT u.id, u.tipo, p.cargo FROM usuarios u LEFT JOIN professores p ON p.usuario_id = u.id WHERE u.id = $1', [id]);
    return (await notificacoes.listar(u, 50)).map((n) => n.texto).filter((texto) => texto.includes(filtro));
}
const registrar = (data) => amb.pedir('/aluno/nova-atividade', { como: ana, corpo: { data, hora_inicio: '08:00', hora_fim: '12:00', descricao: 'Coleta de amostras' } });

test('atividades: somam num aviso só para o supervisor, que some ao avaliar; o estudante recebe o resultado', async () => {
    for (const data of ['2026-11-10', '2026-11-11', '2026-11-12']) await registrar(data);
    assert.deepEqual(await avisosDe(supervisor), ['Ana Andrade enviou 3 atividades para validar.']);
    assert.deepEqual(await avisosDe(orientadora), []);

    const ids = (await amb.sql('SELECT id FROM atividades WHERE aluno_id = $1 ORDER BY id', [ana])).map((a) => a.id);
    await amb.pedir(`/professor/aluno/${ana}/atividade/${ids[0]}/validar`, { como: supervisor, corpo: { a: 1 } });
    await amb.pedir(`/professor/aluno/${ana}/atividade/${ids[1]}/validar`, { como: supervisor, corpo: { a: 1 } });
    await amb.pedir(`/professor/aluno/${ana}/atividade/${ids[2]}/invalidar`, { como: supervisor, corpo: { a: 1 } });
    assert.deepEqual(await avisosDe(supervisor), []);
    assert.deepEqual(await avisosDe(ana), ['Uma atividade foi invalidada pelo supervisor.', '2 atividades foram validadas pelo supervisor.']);
});

test('horas cumpridas: estudante, orientador e supervisor são avisados uma vez, mesmo com o e-mail desligado', async () => {
    await amb.sql('UPDATE alunos SET carga_horaria = 4 WHERE usuario_id = $1', [ana]);
    await registrar('2026-11-10');
    const [{ id }] = await amb.sql('SELECT id FROM atividades WHERE aluno_id = $1', [ana]);
    await amb.pedir(`/professor/aluno/${ana}/atividade/${id}/validar`, { como: supervisor, corpo: { a: 1 } });
    await notificacoes.avisarHorasConcluidas(ana);
    assert.deepEqual(await avisosDe(orientadora), ['Ana Andrade cumpriu as horas. Faltam o relatório, a FAPO e a banca.']);
    assert.deepEqual(await avisosDe(supervisor), ['Ana Andrade cumpriu as horas. Preencha a avaliação (FAC).']);
    assert.equal((await avisosDe(ana, 'cumpriu as horas')).length, 1);
    assert.equal((await amb.sql("SELECT quantidade FROM notificacoes WHERE tipo = 'preencher_fac'"))[0].quantidade, 1);
});

test('solicitação de estágio: setor e orientador recebem; trocar o orientador tira o aviso do anterior; aprovar encerra', async () => {
    const [{ id: concedente }] = await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Agro Vale Ltda', '11222333000181') RETURNING id");
    await amb.sql("UPDATE alunos SET matricula = '2024003' WHERE usuario_id = $1", [carla]);
    const corpo = { orientador_id: String(orientadora), supervisor_id: String(supervisor), concedente_id: String(concedente), carga_horaria: '120', ano_curso: '2',
        atividades_previstas: 'Preparar mudas no viveiro, registrar a irrigação diária e auxiliar no controle de pragas.', tipo_estagio: 'obrigatorio', supervisor_cpf: '529.982.247-25' };
    await amb.pedir('/aluno/estagio', { como: carla, corpo: { ...corpo, acao: 'enviar' } });
    const texto = 'Carla Costa enviou um estágio para aprovar.';
    assert.deepEqual(await avisosDe(servidora), [texto]);
    assert.deepEqual(await avisosDe(orientadora), [texto]);
    assert.deepEqual(await avisosDe(admin), []); // há alguém no setor

    await amb.pedir('/aluno/estagio', { como: carla, corpo: { ...corpo, orientador_id: String(outroProfessor), acao: 'enviar' } });
    assert.deepEqual(await avisosDe(orientadora), []);
    assert.deepEqual(await avisosDe(outroProfessor), [texto]);

    const [{ id: rascunho }] = await amb.sql('SELECT id FROM estagios_rascunhos WHERE aluno_id = $1', [carla]);
    const [{ id }] = await amb.sql('SELECT id FROM notificacoes WHERE usuario_id = $1', [servidora]);
    assert.equal((await amb.pedir(`/notificacoes/${id}`, { como: servidora })).local, `/professor/estagios/novo?rascunho=${rascunho}`);

    // quem ainda não foi aprovado não tem sino
    assert.doesNotMatch(await (await amb.pedir('/aluno/aguardando', { como: carla })).text(), /data-sino/);
    await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora, corpo: { ...corpo, versao_estagio: '0' } });
    assert.deepEqual(await avisosDe(outroProfessor), []);
    assert.deepEqual(await avisosDe(carla), ['Seu estágio foi aprovado. Você já pode registrar atividades.']);
    assert.deepEqual(await avisosDe(supervisor), ['Você agora supervisiona o estágio de Carla Costa.']);
});

test('desligamento: orientador e setor sabem; quem desligou não recebe o próprio aviso', async () => {
    await registrar('2026-11-10');
    await amb.pedir(`/professor/aluno/${ana}/desligar`, { como: servidora, corpo: { versao_estagio: '0', motivo: 'Mudança de local' } });
    assert.deepEqual(await avisosDe(orientadora), ['O desligamento de Ana Andrade foi registrado.']);
    assert.deepEqual(await avisosDe(servidora), []);
    assert.deepEqual(await avisosDe(supervisor), []); // a atividade a validar deixou de valer
    const [{ id }] = await amb.sql('SELECT id FROM desligamentos WHERE aluno_id = $1', [ana]);
    await amb.pedir(`/professor/desligamentos/${id}/reverter`, { como: servidora, corpo: { a: 1 } });
    assert.deepEqual(await avisosDe(orientadora), []);
});

test('banca: avaliadores e estudante são avisados da marcação, da troca e do cancelamento', async () => {
    await amb.sql("INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados) VALUES ($1, 0, 'escrito', 'aprovado', '{}')", [bruno]);
    const corpo = { data: '2099-03-10', hora_inicio: '14:00', hora_fim: '15:00', sala: 'Sala 1', link_reuniao: '', observacoes: '', avaliador_1_id: String(supervisor), avaliador_2_id: String(outroProfessor), versao: '0' };
    const r = await amb.pedir(`/professor/aluno/${bruno}/banca`, { como: orientadora, corpo });
    assert.equal(r.local, '/professor/bancas');
    assert.deepEqual(await avisosDe(supervisor), ['Banca de Bruno Brito marcada.']);
    assert.deepEqual(await avisosDe(bruno), ['Banca do seu estágio marcada.']);
    assert.deepEqual(await avisosDe(orientadora), []);

    await amb.pedir(`/professor/aluno/${bruno}/banca`, { como: orientadora, corpo: { ...corpo, avaliador_1_id: String(semNome), versao: '1' } });
    assert.deepEqual(await avisosDe(outroProfessor), ['Banca de Bruno Brito alterada: confira data, horário e local.']);
    assert.deepEqual(await avisosDe(supervisor), ['Você não participa mais da banca de Bruno Brito.']);

    await amb.pedir(`/professor/aluno/${bruno}/banca/situacao`, { como: orientadora, corpo: { situacao: 'cancelada', versao: '2' } });
    assert.deepEqual(await avisosDe(bruno), ['Banca do seu estágio cancelada.']);
});

test('relatório e FAC: a tarefa some ao ser feita e o estudante sabe do resultado', async () => {
    await amb.sql("INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados) VALUES ($1, 0, 'escrito', 'enviado', '{}')", [bruno]);
    await notificacoes.avisar('relatorio_enviado', bruno, orientadora);
    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'devolver', parecer: 'Detalhar as atividades.' } });
    assert.deepEqual(await avisosDe(orientadora), []);
    assert.deepEqual(await avisosDe(bruno), ['O orientador pediu ajustes no seu relatório.']);

    await notificacoes.avisar('preencher_fac', bruno, externo);
    const notas = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`nota_${i}`, '9']));
    for (let i = 0; i < 2; i += 1) { // salvar de novo não repete o aviso
        await amb.pedir(`/professor/aluno/${bruno}/fac`, { como: externo, corpo: { ...notas, empresa: 'Agro Vale', periodo: 'Outubro', atividades: 'Pomar', versao_estagio: '0' } });
    }
    assert.deepEqual(await avisosDe(externo), []);
    assert.deepEqual(await avisosDe(orientadora), ['O supervisor preencheu a FAC de Bruno Brito.']);
    assert.equal((await amb.sql("SELECT quantidade FROM notificacoes WHERE tipo = 'fac_preenchida' AND usuario_id = $1", [bruno]))[0].quantidade, 1);
});

test('sino e página: contagem, abrir marca como lida, só as próprias, marcar todas', async () => {
    assert.equal((await amb.pedir('/notificacoes')).local, '/login');
    await notificacoes.avisar('relatorio_enviado', bruno, orientadora);
    await notificacoes.avisar('horas_concluidas', bruno, orientadora);
    let html = await (await amb.pedir('/notificacoes', { como: orientadora })).text();
    assert.match(html, /aria-label="Notificações: 2 não lidas"/);
    assert.match(html, /Marcar todas como lidas/);

    const [{ id }] = await amb.sql("SELECT id FROM notificacoes WHERE tipo = 'relatorio_enviado'");
    assert.equal((await amb.pedir(`/notificacoes/${id}`, { como: supervisor })).local, '/notificacoes');
    assert.equal((await amb.pedir('/notificacoes/abc', { como: supervisor })).local, '/notificacoes');
    assert.equal((await amb.sql('SELECT lida_em FROM notificacoes WHERE id = $1', [id]))[0].lida_em, null);
    assert.equal((await amb.pedir(`/notificacoes/${id}`, { como: orientadora })).local, `/professor/aluno/${bruno}/relatorio`);
    assert.match(await (await amb.pedir('/notificacoes', { como: orientadora })).text(), /Notificações: 1 não lida"/);

    await amb.pedir('/notificacoes/lidas', { como: orientadora, corpo: { a: 1 } });
    html = await (await amb.pedir('/notificacoes', { como: orientadora })).text();
    assert.match(html, /aria-label="Notificações"/);
    assert.doesNotMatch(html, /Marcar todas como lidas/);

    // depois de lido, um novo aviso começa outra linha; os antigos são apagados
    await amb.sql("UPDATE notificacoes SET criada_em = NOW() - INTERVAL '91 days'");
    await notificacoes.avisar('relatorio_enviado', bruno, orientadora);
    assert.equal((await amb.sql('SELECT id FROM notificacoes')).length, 1);
    assert.match(await (await amb.pedir('/notificacoes', { como: ana })).text(), /Nenhuma notificação por enquanto/);
});

test('supervisor externo só é levado a telas que pode abrir; conta desativada não recebe', async () => {
    const link = (id, cargo, n) => notificacoes.apresentar({ id: 1, aluno_id: bruno, aluno_nome: 'Bruno', criada_em: new Date(), quantidade: 1, ...n }, { id, tipo: 'professor', cargo }).link;
    assert.equal(link(externo, 'supervisor', { tipo: 'banca', detalhe: 'agendada', supervisor_id: externo }), `/professor/aluno/${bruno}`);
    assert.equal(link(externo, 'supervisor', { tipo: 'preencher_fac', supervisor_id: supervisor }), '/professor/dashboard');
    assert.equal(link(externo, 'supervisor', { tipo: 'preencher_fac', supervisor_id: externo }), `/professor/aluno/${bruno}/fac`);
    assert.doesNotMatch(await (await amb.pedir('/supervisor/pendente', { como: externoPendente })).text(), /data-sino/);

    await amb.sql('UPDATE usuarios SET ativo = false WHERE id = $1', [externo]);
    await notificacoes.avisar('preencher_fac', bruno, externo);
    assert.deepEqual(await amb.sql('SELECT id FROM notificacoes'), []);
});

test('todo tipo tem ícone, texto e link, e uma falha no aviso não interrompe a ação', async (t) => {
    for (const tipo of [...Object.values(DO_ESTUDANTE), ...Object.values(DA_EQUIPE)]) {
        const n = { aluno_id: 1, aluno_nome: 'Ana', detalhe: 'cancelada', quantidade: 1 };
        assert.ok(tipo.icone && tipo.texto(n).endsWith('.'));
        assert.match(tipo.link(n), /^\//);
    }
    const erro = t.mock.method(console, 'error', () => {});
    await notificacoes.avisar('x'.repeat(40), bruno, orientadora);
    assert.equal(erro.mock.callCount(), 1);
});
