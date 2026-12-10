// Supervisor sem cadastro: o estudante informa os dados dele no cadastro do
// estágio. Na aprovação pelo orientador, a conta é criada pendente e o setor
// aprova; na aprovação pelo setor, já entra aprovada. O supervisor recebe um
// e-mail com o acesso quando a conta é aprovada.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { usarConfiguracaoEmail } = require('../src/services/acessoSupervisor');

let amb;
let concedenteId;
let enviados;
const { servidora, orientadora, supervisor, externoPendente, carla } = PESSOAS;
const ATIVIDADES = 'Preparar mudas no viveiro, registrar a irrigação diária e auxiliar no controle de pragas.';

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => {
    await amb.semear();
    [{ id: concedenteId }] = await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Agro Vale Ltda', '11222333000181') RETURNING id");
    await amb.sql("UPDATE alunos SET matricula = '2024003' WHERE usuario_id = $1", [carla]);
    enviados = [];
    usarConfiguracaoEmail(() => ({
        transporte: { sendMail: async (m) => { enviados.push(m); return {}; } }, remetente: 'teste@example.test', urlAplicacao: 'https://estagios.test',
    }));
});
after(async () => { usarConfiguracaoEmail(null); await amb.fechar(); });

const solicitacao = (extra = {}) => ({
    orientador_id: String(orientadora), concedente_id: String(concedenteId),
    carga_horaria: '120', ano_curso: '2', atividades_previstas: ATIVIDADES, tipo_estagio: 'obrigatorio',
    supervisor_novo: '1', supervisor_novo_nome: 'Joana Supervisora', supervisor_novo_email: 'Joana@Agrovale.test',
    supervisor_novo_funcao: 'Engenheira agrônoma', supervisor_cpf: '529.982.247-25', acao: 'enviar', ...extra,
});
const pedidoDaCarla = async () => (await amb.sql('SELECT id, dados FROM estagios_rascunhos WHERE aluno_id = $1', [carla]))[0];
const contaDaJoana = async () => (await amb.sql(
    `SELECT u.id, u.nome, p.aprovado, p.cpf, p.empresa_externa, p.funcao_externa FROM usuarios u JOIN professores p ON p.usuario_id = u.id
     WHERE u.email = 'joana@agrovale.test'`))[0];
// conclui a solicitação da Carla com os dados que ela enviou
const aprovar = async (como) => {
    const { id, dados } = await pedidoDaCarla();
    const corpo = { ...dados, rascunho_id: String(id) };
    delete corpo.horarios;
    return amb.pedir('/professor/estagios', { como, corpo });
};
const avisosDoSetor = async () => Number((await amb.sql(
    "SELECT COUNT(*) AS n FROM notificacoes WHERE tipo = 'supervisor_pendente' AND aluno_id = $1 AND usuario_id = $2", [carla, servidora]))[0].n);

test('o estudante informa o supervisor que não está na lista', async () => {
    const tela = await (await amb.pedir('/aluno/estagio', { como: carla })).text();
    assert.match(tela, /Meu supervisor não está na lista/);
    assert.match(tela, /name="supervisor_novo_email"/);

    // dados incompletos, e-mail do IFC e supervisor já cadastrado voltam com o motivo
    let r = await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo_nome: '', supervisor_cpf: '' }) });
    assert.equal(r.status, 422);
    let html = await r.text();
    assert.match(html, /Informe o nome completo do supervisor/);
    assert.match(html, /Informe o CPF do supervisor/);
    html = await (await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo_email: 'alguem@ifc.edu.br' }) })).text();
    assert.match(html, /Supervisor do IFC: escolha o nome em/);
    const [{ email: emailDoSupervisor }] = await amb.sql('SELECT email FROM usuarios WHERE id = $1', [PESSOAS.externo]);
    html = await (await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo_email: emailDoSupervisor }) })).text();
    assert.match(html, /já tem cadastro: escolha .* na lista/);
    html = await (await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo: '', supervisor_id: '' }) })).text();
    assert.match(html, /marque &#34;Meu supervisor não está na lista&#34;|marque "Meu supervisor não está na lista"/);

    r = await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    assert.equal(r.local, '/aluno/aguardando');
    const { dados } = await pedidoDaCarla();
    assert.equal(dados.supervisor_novo, '1');
    assert.equal(dados.supervisor_novo_email, 'joana@agrovale.test');
    assert.equal(dados.supervisor_id, '');
    // ninguém foi criado ainda
    assert.equal(await contaDaJoana(), undefined);
    // a tela de quem aprova mostra os dados informados
    const revisar = await (await amb.pedir(`/professor/estagios/novo?rascunho=${(await pedidoDaCarla()).id}`, { como: orientadora })).text();
    assert.match(revisar, /name="supervisor_novo" value="1"[^>]*checked/);
    assert.match(revisar, /value="Joana Supervisora"/);
});

test('aprovado pelo orientador, o supervisor fica pendente até o setor aprovar a conta', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    const r = await aprovar(orientadora);
    assert.equal(r.local, `/professor/aluno/${carla}`);
    assert.match(amb.flash(orientadora).message, /Joana Supervisora foi cadastrado e aguarda a aprovação da conta/);

    const joana = await contaDaJoana();
    assert.equal(joana.aprovado, false);
    assert.equal(joana.cpf, '52998224725');
    assert.equal(joana.empresa_externa, 'Agro Vale Ltda');
    assert.equal(joana.funcao_externa, 'Engenheira agrônoma');
    const [aluno] = await amb.sql('SELECT status, supervisor_id FROM alunos WHERE usuario_id = $1', [carla]);
    assert.deepEqual(aluno, { status: 'em_andamento', supervisor_id: joana.id });
    assert.equal(await avisosDoSetor(), 1);
    assert.equal(enviados.length, 0);

    // o setor aprova a conta: some o aviso e o supervisor recebe o acesso
    await amb.pedir(`/professor/usuarios/${joana.id}/aprovar`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /aprovado\. Ele recebeu um e-mail com o acesso/);
    assert.equal((await contaDaJoana()).aprovado, true);
    assert.equal(await avisosDoSetor(), 0);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].to.address, 'joana@agrovale.test');
    assert.match(enviados[0].text, /supervisor do estágio de Carla Costa/);
    assert.match(enviados[0].text, /https:\/\/estagios\.test\/login/);
});

test('aprovado pelo setor, o supervisor já entra aprovado e recebe o acesso', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    await aprovar(servidora);
    assert.match(amb.flash(servidora).message, /Joana Supervisora foi cadastrado e recebeu um e-mail com o acesso/);
    assert.equal((await contaDaJoana()).aprovado, true);
    assert.equal(await avisosDoSetor(), 0);
    assert.equal(enviados.length, 1);
});

test('um supervisor pendente com o mesmo e-mail é reaproveitado', async () => {
    const [{ email }] = await amb.sql('SELECT email FROM usuarios WHERE id = $1', [externoPendente]);
    const antes = Number((await amb.sql('SELECT COUNT(*) AS n FROM usuarios'))[0].n);
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo_email: email }) });
    await aprovar(orientadora);
    assert.equal(Number((await amb.sql('SELECT COUNT(*) AS n FROM usuarios'))[0].n), antes);
    assert.equal((await amb.sql('SELECT supervisor_id FROM alunos WHERE usuario_id = $1', [carla]))[0].supervisor_id, externoPendente);
});

test('escolher da lista continua igual', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ supervisor_novo: '', supervisor_id: String(supervisor) }) });
    await aprovar(orientadora);
    assert.equal((await amb.sql('SELECT supervisor_id FROM alunos WHERE usuario_id = $1', [carla]))[0].supervisor_id, supervisor);
    assert.equal(await contaDaJoana(), undefined);
});
