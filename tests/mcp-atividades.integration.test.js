// Registro de atividades pelo assistente de IA (MCP_ATIVIDADES_HABILITADO): mesmas
// regras da tela, escopo próprio no consentimento, origem marcada para o supervisor
// e conexões antigas (só leitura) sem registro até reconectar.
process.env.MCP_ATIVIDADES_HABILITADO = 'true';
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAssistente } = require('./helpers/mcp');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');

let amb;
let ia;
const { ana, bruno, eva, supervisor, orientadora } = PESSOAS;

before(async () => {
    amb = await criarAmbiente();
    ia = criarAssistente(amb);
});
beforeEach(async () => {
    process.env.MCP_ATIVIDADES_HABILITADO = 'true';
    await amb.semear();
    const escala = { 1: { turnos: [{ inicio: '08:00', fim: '12:00' }, { inicio: '13:00', fim: '15:00' }] } };
    await amb.sql('UPDATE alunos SET horario_trabalho = $2 WHERE usuario_id = $1', [ana, JSON.stringify(escala)]);
    await amb.sql('DELETE FROM mcp_clientes');
});
afterEach(() => { process.env.MCP_ATIVIDADES_HABILITADO = 'true'; });
after(async () => { await amb.fechar(); });

const tokenDe = async (pessoa) => (await ia.conectar(pessoa)).tokens.access_token;
async function chamar(token, args) {
    const { status, dados } = await ia.rpc(token, 'tools/call', { name: 'registrar_atividade', arguments: args });
    assert.equal(status, 200);
    const texto = dados.result.content[0].text;
    return dados.result.isError ? { erro: texto } : JSON.parse(texto);
}
const nomes = async (token) => (await ia.rpc(token, 'tools/list')).dados.result.tools.map((t) => t.name);
const ATIVIDADE = { data: '2026-12-07', hora_inicio: '08:00', hora_fim: '12:00', descricao: 'Poda das macieiras' };

test('consentimento avisa do registro e o token recebe os dois escopos', async () => {
    const cliente = await ia.registrar();
    const { local } = await ia.pedirAutorizacao(cliente, { desafio: ia.pkce().desafio });
    const html = await (await amb.pedir(local, { como: ana })).text();
    assert.match(html, /registrar atividades em seu nome/);
    assert.doesNotMatch(html, /não<\/strong> consegue registrar atividades/);

    const { tokens } = await ia.conectar(ana, cliente);
    assert.deepEqual(tokens.scope.split(' ').sort(), ['estagio:atividades', 'estagio:leitura']);
    const lista = await (await amb.pedir('/conta/assistentes', { como: ana })).text();
    assert.match(lista, /consulta e registra atividades/);
});

test('registra com a origem do assistente, aguardando validação, e avisa o supervisor', async () => {
    const token = await tokenDe(ana);
    const ferramenta = (await ia.rpc(token, 'tools/list')).dados.result.tools.find((t) => t.name === 'registrar_atividade');
    assert.match(ferramenta.description, /Hoje é [a-zçá-]+, \d{4}-\d{2}-\d{2}/);
    assert.equal(ferramenta.annotations.readOnlyHint, false);

    const r = await chamar(token, { ...ATIVIDADE, descricao: '  Poda das macieiras  ' });
    assert.equal(r.registrada, true);
    assert.equal(r.horas, 4);
    assert.equal(r.dia, 'segunda-feira, 07/12/2026');
    assert.equal(r.descricao, 'Poda das macieiras');

    const [linha] = await amb.sql('SELECT * FROM atividades WHERE id = $1', [r.id]);
    assert.equal(linha.aluno_id, ana);
    assert.equal(linha.status_validacao, 'pendente');
    assert.equal(linha.origem, 'assistente');
    const [conexao] = await amb.sql('SELECT id FROM mcp_conexoes WHERE usuario_id = $1', [ana]);
    assert.equal(Number(linha.mcp_conexao_id), Number(conexao.id));
    const [aviso] = await amb.sql("SELECT COUNT(*)::int AS n FROM notificacoes WHERE tipo = 'atividades_novas' AND aluno_id = $1 AND usuario_id = $2", [ana, supervisor]);
    assert.equal(aviso.n, 1);

    // o supervisor e o estudante veem o selo; editada pela tela, volta a ser do sistema
    assert.match(await (await amb.pedir(`/professor/aluno/${ana}?aba=atividades`, { como: supervisor })).text(), /Poda das macieiras <span class="selo-assistente"/);
    assert.match(await (await amb.pedir('/aluno/dashboard?aba=atividades', { como: ana })).text(), /selo-assistente/);
    await amb.sql("UPDATE atividades SET descricao = 'x' WHERE id = $1", [r.id]);
    const atividades = require('../src/models/atividades');
    await atividades.atualizar({ atividadeId: r.id, alunoId: ana, data: '2026-12-07', horaInicio: '08:00', horaFim: '11:00', horas: 3, descricao: 'Poda' });
    const [editada] = await amb.sql('SELECT origem, mcp_conexao_id FROM atividades WHERE id = $1', [r.id]);
    assert.deepEqual({ ...editada }, { origem: 'sistema', mcp_conexao_id: null });
});

test('mesmas regras da tela: domingo, horário, limite diário e descrição', async () => {
    const token = await tokenDe(ana);
    assert.match((await chamar(token, { ...ATIVIDADE, data: '2026-12-06' })).erro, /dia previsto na escala/);
    assert.match((await chamar(token, { ...ATIVIDADE, hora_fim: '07:00' })).erro, /posterior ao horário inicial/);
    assert.match((await chamar(token, { ...ATIVIDADE, hora_fim: '15:00' })).erro, /no máximo 6 horas/);
    assert.match((await chamar(token, { ...ATIVIDADE, data: '07/12/2026' })).erro, /data válida/);
    assert.match((await chamar(token, { ...ATIVIDADE, descricao: 'x'.repeat(141) })).erro, /140 caracteres/);
    assert.match((await chamar(token, { ...ATIVIDADE, descricao: '   ' })).erro, /Preencha todos os campos/);
    assert.equal((await chamar(token, ATIVIDADE)).registrada, true);
    assert.match((await chamar(token, { ...ATIVIDADE, hora_inicio: '13:00', hora_fim: '16:00' })).erro, /Horário registrado fora do previsto em contrato/);
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM atividades WHERE aluno_id = $1', [ana]))[0].n, 1);
});

test('só com o estágio em andamento: concluído e arquivado não registram', async () => {
    for (const pessoa of [bruno, eva]) {
        const { erro } = await chamar(await tokenDe(pessoa), ATIVIDADE);
        assert.match(erro, /estágio em andamento/);
    }
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM atividades WHERE aluno_id = ANY($1)', [[bruno, eva]]))[0].n, 1);
});

test('conexão antiga, só de leitura, pede para reconectar; desligado, a ferramenta some', async () => {
    process.env.MCP_ATIVIDADES_HABILITADO = 'false';
    const { tokens } = await ia.conectar(ana);
    assert.equal(tokens.scope, 'estagio:leitura');
    assert.ok(!(await nomes(tokens.access_token)).includes('registrar_atividade'));

    process.env.MCP_ATIVIDADES_HABILITADO = 'true';
    assert.match((await chamar(tokens.access_token, ATIVIDADE)).erro, /conectar de novo/);
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM atividades WHERE aluno_id = $1', [ana]))[0].n, 0);

    // ligado depois, quem conectou com o registro volta a só consultar se desligarem
    const novo = await tokenDe(ana);
    process.env.MCP_ATIVIDADES_HABILITADO = 'false';
    assert.deepEqual((await nomes(novo)).sort(), ['meu_estagio', 'minhas_horas', 'minhas_pendencias']);
});

test('a equipe não ganha o registro de atividades', async () => {
    process.env.MCP_EQUIPE_HABILITADO = 'true';
    try {
        const { tokens } = await ia.conectar(orientadora);
        assert.equal(tokens.scope, 'estagios:equipe');
        assert.ok(!(await nomes(tokens.access_token)).includes('registrar_atividade'));
    } finally {
        delete process.env.MCP_EQUIPE_HABILITADO;
    }
});
