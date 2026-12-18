// Como o estudante passa a ter acesso: entrar com o Google não cria conta; ele
// preenche o cadastro do estágio, espera a aprovação (orientador escolhido, setor
// de estágios ou administrador) e só então vê atividades e fichas.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS, CURSO } = require('./helpers/ambiente');
const { usarConfiguracaoEmail } = require('../src/services/avisoSolicitacao');

let amb;
let concedenteId;
let enviados;
const { admin, servidora, orientadora, supervisor, externo, outroProfessor, ana, carla, fabio } = PESSOAS;
const CPF = '529.982.247-25';

const fetchReal = globalThis.fetch;
globalThis.fetch = async (endereco, opcoes) => {
    const url = String(endereco);
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 't' });
    if (url.startsWith('https://openidconnect.googleapis.com/')) return Response.json({ sub: 'g-nova', email: 'nova@estudante.test', email_verified: true, name: 'Nova Pessoa' });
    return fetchReal(endereco, opcoes);
};

before(async () => {
    amb = await criarAmbiente({ antesDasRotas() {
        Object.assign(process.env, { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', GOOGLE_CALLBACK_URL: 'https://estagios.example.test/auth/google/callback' });
    } });
});
beforeEach(async () => {
    await amb.semear();
    await amb.sql('DELETE FROM cadastros_rascunhos');
    amb.sessoes.delete('g');
    [{ id: concedenteId }] = await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Agro Vale Ltda', '11222333000181') RETURNING id");
    await amb.sql("UPDATE professores SET empresa_externa = 'Agro Vale Ltda' WHERE usuario_id = $1", [supervisor]);
    enviados = [];
    usarConfiguracaoEmail(() => ({ remetente: 'x@ifc.test', urlAplicacao: 'https://estagios.test', transporte: { sendMail: async (m) => { enviados.push(m); return {}; } } }));
});
after(async () => { usarConfiguracaoEmail(null); await amb.fechar(); globalThis.fetch = fetchReal; });

async function entrar(sessao = 'g') {
    const inicio = await amb.pedir('/estagio/iniciar', { sessao });
    return amb.pedir(`/auth/google/callback?code=c&state=${new URL(inicio.local).searchParams.get('state')}`, { sessao });
}
const cadastro = (extra = {}) => ({
    nome: 'Nova Pessoa', matricula: '2025 000 123', curso: CURSO, ano_curso: '2', orientador_id: String(orientadora), orientador_nome: 'Olga Orientadora', supervisor_id: String(supervisor),
    supervisor_cpf: CPF, concedente_id: String(concedenteId), carga_horaria: '120', tipo_estagio: 'obrigatorio',
    ficha_dados_pessoais: '1', ficha_telefone: '(49) 9 1234-5678', ficha_rg: '12.345.678-X', ficha_orgao: 'SSP / SC', ficha_cpf: '390.533.447-05',
    ficha_detalhada: '1', semestre_curso: '2', concedente_nome: 'Agro Vale Ltda', concedente_documento: '11.222.333/0001-81',
    previsao_inicio: '2099-06-01', previsao_fim: '2100-05-19', quadro_turnos: '1', turno_1_manha: 'on', entrada_1_manha: '08:00', saida_1_manha: '12:00',
    atividades_previstas: 'Preparar mudas no viveiro e registrar a irrigação diária da horta.', acao: 'enviar', ...extra,
});
const contas = () => amb.sql("SELECT id FROM usuarios WHERE email = 'nova@estudante.test'");
async function cadastrar() {
    await entrar();
    await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro() });
    const [{ id, aluno_id: alunoId }] = await amb.sql("SELECT id, aluno_id FROM estagios_rascunhos WHERE criado_por = (SELECT id FROM usuarios WHERE email = 'nova@estudante.test')");
    return { id, alunoId };
}

test('entrar com e-mail sem cadastro não cria conta e só dá acesso ao cadastro', async () => {
    assert.equal((await entrar()).local, '/cadastro');
    assert.deepEqual(await contas(), []);
    for (const rota of ['/aluno/dashboard', '/aluno/estagio', '/aluno/nova-atividade', '/perfil', '/professor/dashboard']) {
        assert.equal((await amb.pedir(rota, { sessao: 'g' })).local, '/login', rota);
    }
    assert.equal((await amb.pedir('/login', { sessao: 'g' })).local, '/cadastro');
    assert.equal((await amb.pedir('/estagio/iniciar', { sessao: 'g' })).local, '/cadastro');
    const tela = await (await amb.pedir('/cadastro', { sessao: 'g' })).text();
    for (const trecho of ['nova@estudante.test', 'action="/cadastro"', 'value="Nova Pessoa"', CURSO, 'Selecione o supervisor', '/auth/google?trocar=1']) assert.ok(tela.includes(trecho), trecho);
    assert.doesNotMatch(tela, /href="\/aluno\/|href="\/perfil"/);
    assert.match((await amb.pedir('/auth/google?trocar=1', { sessao: 'g' })).local, /prompt=select_account/);
    // sem passar pelo Google, não há cadastro
    assert.equal((await amb.pedir('/cadastro')).local, '/login');
    assert.equal((await amb.pedir('/cadastro', { como: ana })).local, '/login');
});

test('o cadastro exige dados pessoais, orientador e supervisor; o rascunho volta no próximo login', async () => {
    await entrar();
    await amb.sql("UPDATE alunos SET matricula = '2024000001' WHERE usuario_id = $1", [ana]);
    const casos = [
        [{ ficha_telefone: '(49) 8 1234-5678' }, /telefone\/WhatsApp/],
        [{ ficha_orgao: '' }, /órgão expedidor/], [{ ficha_cpf: CPF }, /CPF do estudante deve ser diferente/],
        [{ nome: '' }, /Informe o nome completo/], [{ curso: 'Medicina' }, /Selecione o curso/], [{ matricula: 'A1' }, /10 dígitos/],
        [{ matricula: '2024000001' }, /já está cadastrada com outro e-mail/], [{ orientador_id: '', orientador_nome: '' }, /nome do professor orientador/], [{ supervisor_id: '' }, /Selecione o supervisor/],
        [{ ano_curso: '4' }, /o ano vai de 1 a 3/],
        // ano e semestre em todo curso, inclusive nos técnicos integrados
        [{ semestre_curso: '' }, /ano e o semestre/], [{ semestre_curso: '3' }, /ano e o semestre/],
        [{ curso: 'Agronomia - superior', semestre_curso: '' }, /ano e o semestre/], [{ concedente_documento: '' }, /CPF ou CNPJ válido/],
        [{ tipo_estagio: 'nao_obrigatorio', valor_bolsa: '1,00' }, /bolsa mensal/],
        [{ previsao_fim: '2099-06-30' }, /Faltam .*carga obrigatória/],
        [{ carga_horaria: '175' }, /margem de segurança de 18%/],
    ];
    for (const [extra, mensagem] of casos) {
        const r = await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro(extra) });
        assert.equal(r.status, 422);
        assert.match(await r.text(), mensagem);
    }
    await amb.pedir('/cadastro', { sessao: 'g', corpo: { nome: 'Nova P. Silva', email: 'ana@estudante.test', acao: 'rascunho' } });
    assert.match(amb.flash('g').message, /Rascunho salvo/);
    assert.deepEqual(await contas(), []);
    amb.sessoes.delete('g');
    await entrar();
    assert.match(await (await amb.pedir('/cadastro', { sessao: 'g' })).text(), /value="Nova P. Silva"/);
});

test('Pedagogia exige os dados da escola e mantém o endereço no rascunho', async () => {
    await entrar();
    const curso = 'Pedagogia - superior';
    const semEscola = await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro({ curso }) });
    assert.equal(semEscola.status, 422);
    assert.match(await semEscola.text(), /Informe o nome e o endereço completo da escola/);
    const ficha = cadastro({ curso, pedagogia_etapa: 'Estágio 2', pedagogia_tipo: 'Escola Municipal',
        pedagogia_escola: 'Escola de teste', pedagogia_endereco: 'Rua de teste, 10', acao: 'rascunho' });
    await amb.pedir('/cadastro', { sessao: 'g', corpo: ficha });
    const html = await (await amb.pedir('/cadastro', { sessao: 'g' })).text();
    assert.match(html, /Fim previsto[\s\S]*Informações específicas de Pedagogia[\s\S]*Rua de teste, 10/);
    const enviada = await amb.pedir('/cadastro', { sessao: 'g', corpo: { ...ficha, acao: 'enviar' } });
    assert.equal(enviada.local, '/aluno/aguardando');
    const [pedido] = await amb.sql("SELECT dados FROM estagios_rascunhos WHERE aluno_id = (SELECT id FROM usuarios WHERE email = 'nova@estudante.test')");
    assert.equal(pedido.dados.ficha.pedagogia.enderecoEscola, 'Rua de teste, 10');
});

test('enviado, a conta nasce à espera de aprovação e o orientador recebe o e-mail', async () => {
    await entrar();
    const r = await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro({ email: 'ana@estudante.test', aluno_id: String(ana) }) });
    assert.equal(r.local, '/aluno/aguardando');
    const [aluno] = await amb.sql("SELECT u.google_id, u.tipo, a.status, a.matricula, a.curso FROM usuarios u JOIN alunos a ON a.usuario_id = u.id WHERE u.email = 'nova@estudante.test'");
    assert.deepEqual(aluno, { google_id: 'g-nova', tipo: 'aluno', status: 'lista_espera', matricula: '2025000123', curso: CURSO });

    // só o orientador recebe e-mail
    assert.deepEqual(enviados.map((m) => m.to.address), ['orientadora@ifc.edu.br']);
    assert.match(enviados[0].text, /Nova Pessoa .*Agro Vale Ltda[\s\S]*https:\/\/estagios\.test\/professor\/estagios\/novo\?rascunho=\d+/);

    const espera = await (await amb.pedir('/aluno/aguardando', { sessao: 'g' })).text();
    assert.match(espera, /Seu cadastro está em análise/);
    assert.doesNotMatch(espera, /href="\/aluno\/dashboard\?aba=/);
    for (const rota of ['/aluno/dashboard', '/aluno/dashboard?aba=fichas', '/aluno/nova-atividade', '/aluno/ficha-acompanhamento', '/aluno/faa', '/aluno/fac/pdf', '/aluno/relatorio', '/aluno/completar-cadastro']) {
        assert.equal((await amb.pedir(rota, { sessao: 'g' })).local, '/aluno/aguardando', rota);
    }
    assert.equal((await amb.pedir('/aluno/nova-atividade', { sessao: 'g', corpo: { data: '2026-11-10' } })).local, '/aluno/aguardando');

    // corrigir não repete o e-mail; trocar o orientador avisa o novo
    await amb.pedir('/aluno/estagio', { sessao: 'g', corpo: cadastro({ carga_horaria: '100' }) });
    assert.equal(enviados.length, 1);
    await amb.pedir('/aluno/estagio', { sessao: 'g', corpo: cadastro({ orientador_id: String(outroProfessor), orientador_nome: 'Otto Outro' }) });
    assert.deepEqual(enviados.map((m) => m.to.address), ['orientadora@ifc.edu.br', 'outro@ifc.edu.br']);
});

test('a ficha aceita um orientador digitado ainda sem cadastro e encaminha a indicação ao setor', async () => {
    await entrar();
    const resposta = await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro({ orientador_id: '', orientador_nome: 'Pessoa Ainda Sem Cadastro' }) });
    assert.equal(resposta.local, '/aluno/aguardando');
    const [pedido] = await amb.sql("SELECT dados FROM estagios_rascunhos WHERE aluno_id = (SELECT id FROM usuarios WHERE email = 'nova@estudante.test')");
    assert.equal(pedido.dados.orientador_nome, 'Pessoa Ainda Sem Cadastro');
    assert.equal(pedido.dados.orientador_id, '');
    assert.equal(enviados.length, 0);
    assert.match(await (await amb.pedir('/aluno/aguardando', { sessao: 'g' })).text(), /Pessoa Ainda Sem Cadastro/);
});

test('falha ou desligamento do e-mail não impede o cadastro', async (t) => {
    t.mock.method(console, 'error', () => {});
    usarConfiguracaoEmail(() => ({ remetente: 'x', urlAplicacao: 'x', transporte: { sendMail: async () => { throw new Error('fora do ar'); } } }));
    await entrar();
    assert.equal((await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro() })).local, '/aluno/aguardando');
    await amb.sql("INSERT INTO configuracoes_emails (chave, ativo) VALUES ('estagio_aprovar', false) ON CONFLICT (chave) DO UPDATE SET ativo = false");
    const { avisarOrientador } = require('../src/services/avisoSolicitacao');
    assert.deepEqual(await avisarOrientador(carla), { ok: true, desativado: true });
    await amb.sql("UPDATE configuracoes_emails SET ativo = true WHERE chave = 'estagio_aprovar'");
});

test('o orientador escolhido revisa e aprova; os demais professores não', async () => {
    await amb.sql("UPDATE professores SET cpf = '11144477735' WHERE usuario_id = $1", [supervisor]);
    const { id, alunoId } = await cadastrar();
    const tela = `/professor/estagios/novo?rascunho=${id}`;
    assert.match(await (await amb.pedir('/professor/dashboard', { como: orientadora })).text(), /Aprovar o estágio<\/strong>\s*<span>Nova Pessoa/);
    assert.doesNotMatch(await (await amb.pedir('/professor/dashboard', { como: outroProfessor })).text(), /Aprovar o estágio/);

    for (const como of [outroProfessor, externo]) {
        assert.equal((await amb.pedir(tela, { como })).local, '/professor/dashboard');
        assert.equal((await amb.pedir('/professor/estagios', { como, corpo: cadastro({ rascunho_id: String(id) }) })).local, '/professor/dashboard');
    }
    // o orientador não inclui estágio por conta própria nem mexe nas solicitações
    assert.equal((await amb.pedir('/professor/estagios/novo', { como: orientadora })).local, '/professor/inicio');
    assert.equal((await amb.pedir('/professor/estagios', { como: orientadora, corpo: cadastro() })).local, '/professor/inicio');
    assert.equal((await amb.pedir('/professor/estagios', { como: orientadora })).local, '/professor/inicio');
    await amb.pedir(`/professor/estagios/rascunhos/${id}/excluir`, { como: orientadora, corpo: {} });
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [alunoId]))[0].status, 'lista_espera');

    const html = await (await amb.pedir(tela, { como: orientadora })).text();
    assert.match(html, /Aprovar e incluir estágio/);
    assert.doesNotMatch(html, /529\.982\.247-25|111\.444\.777-35|11\.222\.333\/0001-81|Salvar rascunho<|Estudante já cadastrado|Otto Outro<\/option>[\s\S]*Onde será/);

    // aprova só o estudante da solicitação, como orientadora dele, sem trocar o CPF cadastrado
    const r = await amb.pedir('/professor/estagios', { como: orientadora, corpo: cadastro({ rascunho_id: String(id), modo: 'existente', aluno_id: String(carla), orientador_id: String(outroProfessor) }) });
    assert.equal(r.local, `/professor/aluno/${alunoId}`);
    assert.deepEqual(await amb.sql('SELECT status, orientador_id FROM alunos WHERE usuario_id = $1', [alunoId]), [{ status: 'em_andamento', orientador_id: orientadora }]);
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [carla]))[0].status, 'lista_espera');
    assert.equal((await amb.sql('SELECT cpf FROM professores WHERE usuario_id = $1', [supervisor]))[0].cpf, '11144477735');

    const [ficha] = await amb.sql('SELECT ficha_cadastro FROM alunos WHERE usuario_id = $1', [alunoId]);
    // curso integrado: ano e semestre, sem fase (é anual)
    assert.deepEqual([ficha.ficha_cadastro.ano, ficha.ficha_cadastro.semestre, ficha.ficha_cadastro.fase], ['2', 2, null]);
    assert.equal(ficha.ficha_cadastro.dadosPessoais.cpf, '390.533.447-05');
    assert.doesNotMatch(html, /390\.533\.447-05|12\.345\.678-X/);
    assert.equal(ficha.ficha_cadastro.documentoConcedente, '11222333000181');

    // aprovado, o estudante passa a ver tudo
    assert.equal((await amb.pedir('/aluno/aguardando', { sessao: 'g' })).local, '/aluno/dashboard');
    assert.match(await (await amb.pedir('/aluno/dashboard', { sessao: 'g' })).text(), /Nova atividade/);
    // o link do e-mail, depois de aprovado, explica
    await amb.pedir(tela, { como: orientadora });
    assert.match(amb.flash(orientadora).message, /já foi aprovada/);
});

test('o setor e o administrador veem em destaque o que falta aprovar', async () => {
    assert.doesNotMatch(await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text(), /de aprovação<\/strong>|class="nav-contagem"/);
    const { id } = await cadastrar();
    const acompanhamento = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.match(acompanhamento, /1 estágio precisa de aprovação/);
    assert.match(acompanhamento, /class="nav-contagem"[^>]*>1</);
    assert.match(acompanhamento, /Estágio enviado pelo estudante: aguarda aprovação/);
    assert.match(acompanhamento, /O estudante ainda não enviou o cadastro do estágio/); // Carla
    assert.ok(acompanhamento.includes(`/professor/estagios/novo?rascunho=${id}`));
    const doAdmin = await (await amb.pedir('/professor/administracao', { como: admin })).text();
    assert.match(doAdmin, /1 estágio precisa de aprovação/);
    assert.match(doAdmin, /Inclusão de estágios <span class="nav-contagem"/);
    assert.equal((await amb.pedir(`/professor/estagios/novo?rascunho=${id}`, { como: admin })).status, 200);
    assert.doesNotMatch(await (await amb.pedir('/professor/dashboard', { como: orientadora })).text(), /nav-contagem/);
});

test('conta antiga sem cadastro de estudante segue o mesmo caminho e é aproveitada', async () => {
    assert.equal((await amb.pedir('/aluno/dashboard', { como: fabio })).local, '/cadastro');
    const sessao = `u${fabio}`;
    assert.equal(amb.sessoes.get(sessao).user, undefined);
    assert.equal((await amb.pedir('/cadastro', { sessao, corpo: cadastro({ nome: 'Fábio Fontes' }) })).local, '/aluno/aguardando');
    assert.equal(amb.sessoes.get(sessao).user.id, fabio);
    assert.equal((await amb.sql("SELECT COUNT(*)::int AS n FROM usuarios WHERE email = 'fabio@estudante.test'"))[0].n, 1);
    amb.sessoes.delete(sessao);

    // o mesmo no login, quando a conta do Google já tinha sido criada
    await amb.sql("INSERT INTO usuarios (nome, email, tipo, google_id) VALUES ('Nova', 'nova@estudante.test', 'aluno', 'g-nova')");
    assert.equal((await entrar()).local, '/cadastro');
    assert.equal((await amb.pedir('/cadastro', { sessao: 'g' })).status, 200);
});

test('e-mail cadastrado pelo setor no meio do preenchimento: entra de novo na conta certa', async () => {
    await entrar();
    await amb.sql("INSERT INTO usuarios (nome, email, tipo) VALUES ('Nova', 'nova@estudante.test', 'professor')");
    assert.equal((await amb.pedir('/cadastro', { sessao: 'g', corpo: cadastro() })).local, '/');
    assert.match(amb.flash('g').message, /já tem cadastro/);
    assert.equal(amb.sessoes.get('g').novoEstudante, undefined);
});

test('desligado mantém o histórico; arquivado antes da aprovação só vê o aviso', async () => {
    await amb.sql('UPDATE alunos SET arquivado = true WHERE usuario_id = $1', [carla]);
    assert.equal((await amb.pedir('/aluno/estagio', { como: carla })).local, '/aluno/aguardando');
    assert.match(await (await amb.pedir('/aluno/aguardando', { como: carla })).text(), /Cadastro arquivado/);

    await amb.pedir(`/professor/aluno/${ana}/desligar`, { como: servidora, corpo: { versao_estagio: '0', motivo: 'Mudança de local' } });
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [ana]))[0].status, 'lista_espera');
    assert.match(await (await amb.pedir('/aluno/dashboard', { como: ana })).text(), /Cadastrar novo estágio/);
});
