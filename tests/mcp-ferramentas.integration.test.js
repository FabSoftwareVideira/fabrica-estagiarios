// Assistentes de IA: ferramentas do servidor MCP. Só leitura, sempre do estágio
// de quem autorizou, com as mesmas regras e etapas das telas do sistema.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAssistente } = require('./helpers/mcp');
const { criarAmbiente, PESSOAS, CURSO } = require('./helpers/ambiente');
const facsModel = require('../src/models/facs');
const oauth = require('../src/models/mcpOauth');

let amb;
let ia;
const { ana, bruno, carla, davi, eva, fabio, orientadora } = PESSOAS;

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

test('lista as três ferramentas, todas só de leitura', async () => {
    const { status, dados } = await ia.rpc(await tokenDe(ana), 'tools/list');
    assert.equal(status, 200);
    const ferramentas = dados.result.tools;
    assert.deepEqual(ferramentas.map((f) => f.name).sort(), ['meu_estagio', 'minhas_horas', 'minhas_pendencias']);
    for (const f of ferramentas) {
        assert.equal(f.annotations.readOnlyHint, true);
        assert.equal(f.annotations.destructiveHint, false);
        // nenhuma pede o estudante: a pessoa é sempre a do token
        assert.deepEqual(Object.keys(f.inputSchema.properties || {}), []);
    }
});

test('initialize funciona sem sessão (transporte sem estado)', async () => {
    const { status, dados, headers } = await ia.rpc(await tokenDe(ana), 'initialize', {
        protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' },
    });
    assert.equal(status, 200);
    assert.equal(dados.result.serverInfo.name, 'fabrica-estagiarios');
    assert.ok(dados.result.capabilities.tools);
    assert.equal(headers.get('mcp-session-id'), null);
});

test('meu_estagio: situação, concedente e responsáveis do estágio em andamento', async () => {
    const dados = await ia.ferramenta(await tokenDe(ana), 'meu_estagio');
    assert.deepEqual(dados.situacao, { chave: 'em_andamento', rotulo: 'Em andamento' });
    assert.equal(dados.estudante, 'Ana Andrade');
    assert.equal(dados.curso, CURSO);
    assert.equal(dados.concedente, 'Agro Vale');
    assert.equal(dados.orientador, 'Olga Orientadora');
    assert.equal(dados.supervisor, 'Saulo Supervisor');
    assert.equal(dados.carga_horaria, 100);
    assert.equal(dados.banca, null);
});

test('minhas_horas: só as validadas contam; mostra o que aguarda validação e o que foi invalidado', async () => {
    await amb.sql(`INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, status_validacao, avaliado_por) VALUES
        ($1, '2026-11-02', '08:00', '18:00', 10, 'Poda das macieiras', 'validada', 13),
        ($1, '2026-11-03', '08:00', '12:00', 4, 'Irrigação', 'pendente', NULL),
        ($1, '2026-11-04', '08:00', '10:00', 2, 'Registro duplicado', 'invalidada', 13)`, [ana]);
    const dados = await ia.ferramenta(await tokenDe(ana), 'minhas_horas');
    assert.equal(dados.carga_horaria, 100);
    assert.equal(dados.horas_validadas, 10);
    assert.equal(dados.horas_aguardando_validacao, 4);
    assert.equal(dados.horas_que_faltam, 90);
    assert.equal(dados.percentual_validado, 10);
    assert.deepEqual(dados.atividades_aguardando_validacao, [{ data: '03/11/2026', horas: 4, descricao: 'Irrigação' }]);
    assert.deepEqual(dados.atividades_invalidadas, [{ data: '04/11/2026', horas: 2, descricao: 'Registro duplicado' }]);
});

test('minhas_pendencias: horas cumpridas, a etapa atual é a FAC do supervisor; a média não aparece', async () => {
    const token = await tokenDe(bruno);
    let dados = await ia.ferramenta(token, 'minhas_pendencias');
    assert.deepEqual(dados.situacao, { chave: 'aguardando_banca', rotulo: 'Aguardando banca' });
    assert.deepEqual(dados.etapas.map((e) => e.etapa),
        ['Cadastro aprovado', 'Horas de estágio', 'FAC', 'FAA', 'Relatório', 'FAPO', 'Banca', 'Ata da banca', 'Ata no SIPAC']);
    assert.deepEqual(dados.etapas.slice(0, 2).map((e) => e.concluida), [true, true]);
    assert.deepEqual(dados.etapa_atual, { etapa: 'FAC', responsavel: 'Supervisor', detalhe: 'Aguardando o supervisor' });
    assert.equal(dados.etapas.find((e) => e.etapa === 'FAA').detalhe, 'Aguardando o estudante');

    await facsModel.salvar(bruno, { id: PESSOAS.externo, nome: 'Elisa Externa' }, {
        empresa: 'Agro Vale', curso: CURSO, periodo: '05/10/2026 a 05/10/2026', notas: Array(10).fill(8),
        atividades: 'Pomar', comentarios: '', local_assinatura: 'Videira', data_assinatura: '2026-11-12',
    });
    dados = await ia.ferramenta(token, 'minhas_pendencias');
    const fac = dados.etapas.find((e) => e.etapa === 'FAC');
    assert.equal(fac.concluida, true);
    assert.equal(fac.detalhe, 'Preenchida pelo supervisor');
    assert.doesNotMatch(JSON.stringify(dados), /Média|Nota \d/);
    assert.equal(dados.etapa_atual.etapa, 'FAA');
});

test('estágio encerrado aguarda o registro da ata no SIPAC', async () => {
    const token = await tokenDe(davi);
    assert.equal((await ia.ferramenta(token, 'meu_estagio')).situacao.chave, 'aguardando_ata');
    const dados = await ia.ferramenta(token, 'minhas_pendencias');
    assert.equal(dados.etapa_atual.etapa, 'FAC');
    assert.equal(dados.etapas.find((e) => e.etapa === 'Ata da banca').concluida, true);
    assert.equal(dados.etapas.find((e) => e.etapa === 'Ata no SIPAC').concluida, false);

    await amb.sql('UPDATE alunos SET ata_sipac_em = NOW() WHERE usuario_id = $1', [davi]);
    assert.equal((await ia.ferramenta(token, 'meu_estagio')).situacao.chave, 'encerrado');
    assert.equal((await ia.ferramenta(token, 'minhas_pendencias')).etapas.find((e) => e.etapa === 'Ata no SIPAC').concluida, true);
});

test('estágio arquivado aparece como arquivado e sem previsão de término', async () => {
    const token = await tokenDe(eva);
    assert.equal((await ia.ferramenta(token, 'meu_estagio')).situacao.chave, 'arquivado');
    assert.equal((await ia.ferramenta(token, 'minhas_horas')).previsao_termino, null);
});

test('cadastro em análise ou inexistente: as ferramentas avisam, sem dados do estágio', async () => {
    for (const nome of ['meu_estagio', 'minhas_horas', 'minhas_pendencias']) {
        const emAnalise = await ia.ferramenta(await tokenDe(carla), nome);
        assert.equal(emAnalise.situacao.chave, 'aguardando_aprovacao');
        assert.match(emAnalise.mensagem, /em análise/);
        assert.equal(emAnalise.horas_validadas, undefined);

        const semCadastro = await ia.ferramenta(await tokenDe(fabio), nome);
        assert.equal(semCadastro.situacao.chave, 'sem_cadastro');
    }
});

test('argumentos extras não trocam o estudante consultado', async () => {
    const token = await tokenDe(ana);
    const { dados } = await ia.rpc(token, 'tools/call', { name: 'meu_estagio', arguments: { aluno_id: bruno, usuario_id: bruno } });
    assert.equal(JSON.parse(dados.result.content[0].text).estudante, 'Ana Andrade');
});

test('conta que não é de estudante é recusada no /mcp, mesmo com token', async () => {
    // a tela de consentimento não deixa professor autorizar; aqui o token é criado direto no banco
    const cliente = await ia.registrar();
    const codigo = await oauth.autorizar({ clientId: cliente.client_id, usuarioId: orientadora, escopos: ['estagio:leitura'],
        recurso: 'http://localhost/mcp', codeChallenge: 'x'.repeat(43), redirectUri: 'https://assistente.test/callback' });
    const { conexao_id: conexao } = await oauth.gastarCodigo(cliente.client_id, codigo);
    const { access_token: token } = await oauth.emitirTokens(conexao, 'estagio:leitura');
    const r = await ia.rpc(token, 'tools/list');
    assert.equal(r.status, 403);
});
