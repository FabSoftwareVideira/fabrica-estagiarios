// Assistentes de IA para a equipe interna (MCP_EQUIPE_HABILITADO): cada papel vê
// pelo assistente o mesmo que vê nas telas, o supervisor externo fica de fora e
// toda consulta fica registrada para a administração.
process.env.MCP_EQUIPE_HABILITADO = 'true';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAssistente } = require('./helpers/mcp');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const oauth = require('../src/models/mcpOauth');

let amb;
let ia;
const { admin, servidora, orientadora, supervisor, externo, outroProfessor, ana, bruno, carla, davi } = PESSOAS;

before(async () => {
    amb = await criarAmbiente();
    ia = criarAssistente(amb);
});
beforeEach(async () => {
    await amb.semear();
    await amb.sql('DELETE FROM mcp_clientes');
});
after(async () => { await amb.fechar(); });

const tokenDe = async (pessoa) => (await ia.conectar(pessoa)).tokens.access_token;
const ids = (dados) => dados.estudantes.map((e) => e.id).sort();
async function chamar(token, nome, args = {}) {
    const { status, dados } = await ia.rpc(token, 'tools/call', { name: nome, arguments: args });
    assert.equal(status, 200);
    return dados.result.isError ? { erro: dados.result.content[0].text } : JSON.parse(dados.result.content[0].text);
}

test('consentimento da equipe avisa sobre dados de estudantes; o token recebe o escopo da equipe', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: ia.pkce().desafio });
    const html = await (await amb.pedir(local, { como: orientadora })).text();
    assert.match(html, /aos estágios que você acompanha\?/);
    assert.match(html, /menores de idade/);
    assert.match(html, /Cada consulta fica\s+registrada/);

    const { tokens } = await ia.conectar(orientadora, cliente);
    assert.equal(tokens.scope, 'estagios:equipe');
});

test('supervisor externo não conecta, nem com token criado direto no banco', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: ia.pkce().desafio });
    assert.match(await (await amb.pedir(local, { como: externo })).text(), /Indisponível para supervisores externos/);
    const r = await amb.pedir('/oauth/consentimento', { como: externo, corpo: { ...ia.camposDe(local), decisao: 'permitir' } });
    assert.equal((await ia.destinoDe(r)).searchParams.get('error'), 'access_denied');

    const codigo = await oauth.autorizar({ clientId: cliente.client_id, usuarioId: externo, escopos: ['estagios:equipe'],
        recurso: 'http://localhost/mcp', codeChallenge: 'x'.repeat(43), redirectUri: 'https://assistente.test/callback' });
    const { conexao_id: conexao } = await oauth.gastarCodigo(cliente.client_id, codigo);
    const { access_token: token } = await oauth.emitirTokens(conexao, 'estagios:equipe');
    assert.equal((await ia.rpc(token, 'tools/list')).status, 403);
    assert.equal((await amb.pedir('/conta/assistentes', { como: externo })).status, 404);
});

test('token de estudante não abre as ferramentas da equipe, e vice-versa', async () => {
    const doEstudante = await tokenDe(ana);
    const nomes = (await ia.rpc(doEstudante, 'tools/list')).dados.result.tools.map((t) => t.name);
    assert.ok(!nomes.includes('meus_estagiarios'));
    const daEquipe = await tokenDe(orientadora);
    assert.ok(!(await ia.rpc(daEquipe, 'tools/list')).dados.result.tools.some((t) => t.name === 'meu_estagio'));
});

test('ferramentas: indicadores só para o setor de estágios e a administração', async () => {
    const nomes = async (pessoa) => (await ia.rpc(await tokenDe(pessoa), 'tools/list')).dados.result.tools.map((t) => t.name).sort();
    assert.deepEqual(await nomes(orientadora), ['estagio_do_estudante', 'meus_estagiarios', 'minhas_tarefas']);
    assert.deepEqual(await nomes(servidora), ['estagio_do_estudante', 'indicadores', 'meus_estagiarios', 'minhas_tarefas']);
    assert.deepEqual(await nomes(admin), ['estagio_do_estudante', 'indicadores', 'meus_estagiarios', 'minhas_tarefas']);
    for (const pessoa of [orientadora, servidora]) {
        for (const f of (await ia.rpc(await tokenDe(pessoa), 'tools/list')).dados.result.tools) assert.equal(f.annotations.readOnlyHint, true);
    }
});

test('meus_estagiarios: a mesma lista do painel; o setor vê todos', async () => {
    assert.deepEqual(ids(await chamar(await tokenDe(orientadora), 'meus_estagiarios')), [ana, bruno, davi]);
    assert.deepEqual(ids(await chamar(await tokenDe(supervisor), 'meus_estagiarios')), [ana, davi]);
    assert.deepEqual(ids(await chamar(await tokenDe(outroProfessor), 'meus_estagiarios')), []);
    const doSetor = await chamar(await tokenDe(servidora), 'meus_estagiarios');
    assert.deepEqual(ids(doSetor), [ana, bruno, carla, davi]);
    assert.match(doSetor.visao, /todos/);

    const filtrado = await chamar(await tokenDe(orientadora), 'meus_estagiarios', { situacao: 'em_andamento' });
    assert.deepEqual(ids(filtrado), [ana]);
    const [itemAna] = filtrado.estudantes;
    assert.deepEqual(itemAna.seu_papel, ['orientador']);
    assert.equal(itemAna.concedente, 'Agro Vale');
    assert.equal(itemAna.carga_horaria, 100);
    // nada de e-mail, CPF ou matrícula na resposta
    assert.doesNotMatch(JSON.stringify(filtrado), /@|cpf|matricula|2024001/i);
    assert.deepEqual(ids(await chamar(await tokenDe(orientadora), 'meus_estagiarios', { busca: 'bruno' })), [bruno]);
});

test('meus_estagiarios: o motivo do desligamento não vai para o assistente', async () => {
    // pela tela, como o supervisor faz
    const r = await amb.pedir(`/professor/aluno/${ana}/desligar`, { como: supervisor, corpo: { motivo: 'Questão de saúde na família' } });
    assert.equal(r.status, 302);
    assert.equal((await amb.sql('SELECT motivo FROM desligamentos WHERE aluno_id = $1', [ana]))[0].motivo, 'Questão de saúde na família');

    const dados = await chamar(await tokenDe(servidora), 'meus_estagiarios', { situacao: 'desligado' });
    assert.deepEqual(ids(dados), [ana]);
    assert.ok(dados.estudantes[0].pendencias.includes('Desligado: aguarda novo estágio'));
    assert.doesNotMatch(JSON.stringify(dados), /saúde/);
});

test('estagio_do_estudante: só quem pode ver nas telas; nome repetido pede para escolher', async () => {
    const daOrientadora = await tokenDe(orientadora);
    const detalhe = await chamar(daOrientadora, 'estagio_do_estudante', { estudante: 'Ana' });
    assert.equal(detalhe.id, ana);
    assert.equal(detalhe.estagio.situacao.chave, 'em_andamento');
    assert.equal(detalhe.horas.carga_horaria, 100);
    assert.ok(Array.isArray(detalhe.etapas.etapas));
    assert.equal((await chamar(daOrientadora, 'estagio_do_estudante', { estudante: '2024002' })).id, bruno);

    // Carla está na lista de espera, sem orientador: é do setor de estágios
    assert.equal((await chamar(daOrientadora, 'estagio_do_estudante', { estudante: String(carla) })).encontrados, 0);
    assert.equal((await chamar(await tokenDe(outroProfessor), 'estagio_do_estudante', { estudante: 'Ana' })).encontrados, 0);
    assert.equal((await chamar(await tokenDe(servidora), 'estagio_do_estudante', { estudante: 'Carla' })).id, carla);

    await amb.sql("INSERT INTO usuarios (id, nome, email, tipo, nome_confirmado) VALUES (290, 'Ana Beatriz', 'anab@estudante.test', 'aluno', true)");
    await amb.sql("INSERT INTO alunos (usuario_id, matricula, curso, empresa, status, supervisor_id, orientador_id, carga_horaria) VALUES (290, '2024090', NULL, 'Agro Vale', 'em_andamento', 13, 12, 60)");
    const ambiguo = await chamar(daOrientadora, 'estagio_do_estudante', { estudante: 'ana' });
    assert.equal(ambiguo.encontrados, 2);
    assert.deepEqual(ambiguo.estudantes.map((e) => e.id).sort(), [ana, 290]);
});

test('minhas_tarefas: atividades a validar e FAC (supervisor), relatório a avaliar (orientador), atas no SIPAC (setor)', async () => {
    await amb.sql(`INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, status_validacao)
        VALUES ($1, '2026-11-03', '08:00', '12:00', 4, 'Irrigação', 'pendente')`, [ana]);
    await amb.sql('UPDATE alunos SET supervisor_id = $1 WHERE usuario_id = $2', [supervisor, bruno]);
    await amb.sql(`INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados, arquivo, arquivo_nome)
        VALUES ($1, 0, 'pdf', 'enviado', '{}'::jsonb, 'x'::bytea, 'relatorio.pdf')`, [bruno]);

    const doSupervisor = await chamar(await tokenDe(supervisor), 'minhas_tarefas');
    assert.deepEqual(doSupervisor.validar_atividades.map((t) => [t.estudante, t.horas_aguardando]), [['Ana Andrade', 4]]);
    assert.deepEqual(doSupervisor.preencher_fac.map((t) => t.estudante), ['Bruno Brito']);

    const daOrientadora = await chamar(await tokenDe(orientadora), 'minhas_tarefas');
    assert.deepEqual(daOrientadora.avaliar_relatorio.map((t) => t.estudante), ['Bruno Brito']);
    assert.equal(daOrientadora.setor_de_estagios, undefined);

    const doSetor = await chamar(await tokenDe(servidora), 'minhas_tarefas');
    assert.ok(doSetor.setor_de_estagios.atas_para_registrar_no_sipac.some((t) => t.id === davi));
});

test('indicadores: totais por situação e curso, sem nomes', async () => {
    const dados = await chamar(await tokenDe(servidora), 'indicadores');
    assert.equal(dados.total, 4);
    assert.equal(dados.por_situacao['Em andamento'], 1);
    assert.doesNotMatch(JSON.stringify(dados), /Ana|Bruno|Carla|Davi/);
    const recusado = await ia.rpc(await tokenDe(orientadora), 'tools/call', { name: 'indicadores', arguments: {} });
    assert.ok(recusado.dados.error || recusado.dados.result.isError);
});

test('cada consulta da equipe fica registrada; só o administrador vê o registro', async () => {
    const token = await tokenDe(orientadora);
    await chamar(token, 'estagio_do_estudante', { estudante: 'Ana' });
    await chamar(token, 'meus_estagiarios');
    await ia.ferramenta(await tokenDe(ana), 'meu_estagio'); // consulta do próprio estudante não entra

    const registro = await amb.sql('SELECT usuario_id, ferramenta, aluno_id, quantidade, conexao_id FROM mcp_consultas ORDER BY id');
    assert.deepEqual(registro.map((r) => [r.usuario_id, r.ferramenta, r.aluno_id, r.quantidade]),
        [[orientadora, 'estagio_do_estudante', ana, 1], [orientadora, 'meus_estagiarios', null, 3]]);
    assert.ok(registro.every((r) => r.conexao_id));

    const tela = await amb.pedir('/professor/administracao/consultas-ia', { como: admin });
    assert.equal(tela.status, 200);
    const html = await tela.text();
    assert.match(html, /Olga Orientadora/);
    assert.match(html, /Ana Andrade/);
    assert.match(html, /Estágio de um estudante/);
    assert.notEqual((await amb.pedir('/professor/administracao/consultas-ia', { como: servidora })).status, 200);
    assert.match(await (await amb.pedir('/professor/administracao', { como: admin })).text(), /Consultas por assistentes de IA/);

    // revogar a conexão não apaga o registro
    await amb.sql('UPDATE mcp_conexoes SET revogada_em = NOW()');
    assert.equal((await amb.sql('SELECT * FROM mcp_consultas')).length, 2);
});

test('desligar MCP_EQUIPE_HABILITADO corta na hora quem já estava conectado', async () => {
    const token = await tokenDe(orientadora);
    process.env.MCP_EQUIPE_HABILITADO = 'false';
    try {
        assert.equal((await ia.rpc(token, 'tools/list')).status, 403);
        assert.equal((await amb.pedir('/conta/assistentes', { como: orientadora })).status, 404);
    } finally {
        process.env.MCP_EQUIPE_HABILITADO = 'true';
    }
    assert.equal((await ia.rpc(token, 'tools/list')).status, 200);
});

test('o professor vê e desconecta os próprios assistentes no perfil', async () => {
    await tokenDe(orientadora);
    assert.match(await (await amb.pedir('/perfil', { como: orientadora })).text(), /Conectar e ver\s+assistentes/);
    const tela = await (await amb.pedir('/conta/assistentes', { como: orientadora })).text();
    assert.match(tela, /os estágios que você acompanha/);
    assert.match(tela, /Assistente de Teste/);

    const itemDoMenu = /href="\/conta\/assistentes" class="nav-user-item"/;
    assert.match(await (await amb.pedir('/professor/dashboard', { como: orientadora })).text(), itemDoMenu);
    assert.doesNotMatch(await (await amb.pedir('/professor/dashboard', { como: externo })).text(), itemDoMenu);
});
