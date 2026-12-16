// O estudante cadastra o próprio estágio na mesma tela da inclusão feita pelo
// setor. Ele continua na lista de espera até alguém revisar e aprovar.
// O estudante não cadastra concedente: escolhe uma da lista.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');

let amb;
let concedenteId;
const { servidora, orientadora, supervisor, externo, ana, carla } = PESSOAS;
const ATIVIDADES = 'Preparar mudas no viveiro, registrar a irrigação diária e auxiliar no controle de pragas.';

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => {
    await amb.semear();
    [{ id: concedenteId }] = await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Agro Vale Ltda', '11222333000181') RETURNING id");
    await amb.sql("UPDATE alunos SET matricula = '2024003' WHERE usuario_id = $1", [carla]);
});
after(async () => { await amb.fechar(); });

const solicitacao = (extra = {}) => ({
    orientador_id: String(orientadora), supervisor_id: String(supervisor), concedente_id: String(concedenteId),
    carga_horaria: '120', ano_curso: '2', auxilio_estudantil: 'on', atividades_previstas: ATIVIDADES,
    tipo_estagio: 'obrigatorio', supervisor_cpf: '529.982.247-25', acao: 'enviar', ...extra,
});
const pedidoDaCarla = async () => (await amb.sql('SELECT id, dados, enviado_em FROM estagios_rascunhos WHERE aluno_id = $1', [carla]))[0];

test('quem nunca teve estágio aprovado é levado ao cadastro do estágio', async () => {
    assert.equal((await amb.pedir('/aluno/dashboard', { como: carla })).local, '/aluno/aguardando');
    assert.equal((await amb.pedir('/aluno/aguardando', { como: carla })).local, '/aluno/estagio');

    // quem já tem estágio não usa essa tela
    assert.equal((await amb.pedir('/aluno/estagio', { como: ana })).local, '/aluno/dashboard');
    assert.match(amb.flash(ana).message, /já foi definido/);
    assert.equal((await amb.pedir('/aluno/estagio', { como: orientadora })).local, '/professor/dashboard');
});

test('o estudante vê a mesma tela, mas só escolhe a concedente e não vê documentos', async () => {
    await amb.sql("UPDATE professores SET cpf = '52998224725' WHERE usuario_id = $1", [externo]);
    const tela = await (await amb.pedir('/aluno/estagio', { como: carla })).text();
    for (const trecho of ['Cadastrar meu estágio', 'Seus dados', 'Carla Costa', 'data-titulo="Concedente"', 'Agro Vale Ltda',
        'Informe CPF, CNPJ numérico ou CNPJ alfanumérico', 'Enviar para aprovação', 'name="acao" value="rascunho"']) {
        assert.ok(tela.includes(trecho), trecho);
    }
    assert.doesNotMatch(tela, /Estudante já cadastrado|Novo estudante/);
    assert.doesNotMatch(tela, /href="\/professor\/concedentes"/);
    // o CPF do supervisor não chega ao estudante. Da concedente, a ficha mostra o CNPJ (dado
    // público, para achar a empresa), mas o CPF de pessoa física só aparece mascarado.
    assert.doesNotMatch(tela, /529\.982\.247-25|data-cpf="\d/);
    await amb.sql("INSERT INTO concedentes (nome, documento) VALUES ('Pessoa Concedente', '39053344705')");
    const comPessoaFisica = await (await amb.pedir('/aluno/estagio', { como: carla })).text();
    assert.doesNotMatch(comPessoaFisica, /39053344705|390\.533\.447-05/);
    assert.match(comPessoaFisica, /\*\*\*\.533\.447-\*\*/);
    assert.match(tela, /action="\/aluno\/estagio"/);
});

test('rascunho fica só com o estudante; enviado, vai para o setor e ele continua na lista de espera', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: { orientador_id: String(orientadora), acao: 'rascunho' } });
    assert.match(amb.flash(carla).message, /Rascunho salvo/);
    const rascunho = await pedidoDaCarla();
    assert.equal(rascunho.enviado_em, null);
    assert.equal(rascunho.dados.orientador_id, String(orientadora));
    assert.doesNotMatch(await (await amb.pedir('/professor/estagios', { como: servidora })).text(), /Carla Costa/);
    assert.equal((await amb.pedir(`/professor/estagios/novo?rascunho=${rascunho.id}`, { como: servidora })).local, '/professor/estagios');
    assert.match(await (await amb.pedir('/aluno/estagio', { como: carla })).text(), new RegExp(`name="orientador_id" type="hidden" value="${orientadora}"`));

    // envio com problema volta para a tela com o que foi digitado
    const erro = await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ remunerado: 'on' }) });
    assert.equal(erro.status, 422);
    const html = await erro.text();
    assert.match(html, /Estágio obrigatório não é remunerado/);
    assert.ok(html.includes(ATIVIDADES));
    assert.equal((await pedidoDaCarla()).enviado_em, null);

    const r = await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    assert.equal(r.local, '/aluno/aguardando');
    assert.match(amb.flash(carla).message, /Solicitação enviada/);
    const enviada = await pedidoDaCarla();
    assert.ok(enviada.enviado_em);
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [carla]))[0].status, 'lista_espera');

    const espera = await (await amb.pedir('/aluno/aguardando', { como: carla })).text();
    assert.match(espera, /Seu cadastro está em análise/);
    assert.match(espera, /Olga Orientadora/);
    assert.match(espera, /Ver ou alterar o cadastro/);
    // depois de enviada, não volta a ser rascunho: só envia alterações
    const tela = await (await amb.pedir('/aluno/estagio', { como: carla })).text();
    assert.match(tela, /Enviar alterações/);
    assert.doesNotMatch(tela, /value="rascunho"/);
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ acao: 'rascunho' }) });
    assert.ok((await pedidoDaCarla()).enviado_em);
});

test('o estudante precisa ter matrícula e só cadastra o próprio estágio', async () => {
    await amb.sql('UPDATE alunos SET matricula = NULL WHERE usuario_id = $1', [carla]);
    assert.match(await (await amb.pedir('/aluno/estagio', { como: carla })).text(), /Informe sua matrícula em <a href="\/perfil">Meu perfil<\/a>/);
    const semMatricula = await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    assert.equal(semMatricula.status, 422);
    assert.match(await semMatricula.text(), /Informe sua matrícula em &#34;Meu perfil&#34;|Informe sua matrícula em "Meu perfil"/);

    await amb.sql("UPDATE alunos SET matricula = '2024003' WHERE usuario_id = $1", [carla]);
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao({ modo: 'novo', aluno_id: String(ana) }) });
    assert.equal((await pedidoDaCarla()).dados.aluno_id, String(carla));
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM estagios_rascunhos WHERE aluno_id = $1', [ana]))[0].n, 0);
});

test('o setor revisa a solicitação na tela de inclusão e aprova', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    const { id } = await pedidoDaCarla();

    const lista = await (await amb.pedir('/professor/estagios', { como: servidora })).text();
    assert.match(lista, /Estágios para aprovar/);
    assert.match(lista, /Carla Costa/);
    assert.match(lista, /Agro Vale Ltda · orientador: Olga Orientadora · enviada em/);
    assert.match(lista, new RegExp(`/professor/estagios/novo\\?rascunho=${id}"[^>]*>[\\s\\S]*?Revisar e aprovar`));

    const tela = await (await amb.pedir(`/professor/estagios/novo?rascunho=${id}`, { como: servidora })).text();
    assert.match(tela, /Solicitação de Carla Costa/);
    assert.match(tela, /Enviada pelo estudante em/);
    assert.match(tela, new RegExp(`<option value="${concedenteId}"[^>]*selected>Agro Vale Ltda`));
    assert.match(tela, /Aprovar e incluir estágio/);

    // o setor conclui com os dados que vieram do estudante
    const dados = (await pedidoDaCarla()).dados;
    const corpo = { ...dados, rascunho_id: String(id), auxilio_estudantil: dados.auxilio_estudantil, horarios: undefined };
    delete corpo.horarios;
    const r = await amb.pedir('/professor/estagios', { como: servidora, corpo });
    assert.equal(r.local, `/professor/aluno/${carla}`);
    const [aluno] = await amb.sql('SELECT status, concedente_id, orientador_id, supervisor_id, ano_curso, estagio_obrigatorio FROM alunos WHERE usuario_id = $1', [carla]);
    assert.deepEqual(aluno, { status: 'em_andamento', concedente_id: concedenteId, orientador_id: orientadora, supervisor_id: supervisor, ano_curso: '2', estagio_obrigatorio: true });
    assert.equal(await pedidoDaCarla(), undefined);
    assert.equal((await amb.sql('SELECT cpf FROM professores WHERE usuario_id = $1', [supervisor]))[0].cpf, '52998224725');
    assert.doesNotMatch(await (await amb.pedir('/professor/estagios', { como: servidora })).text(), /Carla Costa/);
});

test('a aprovação de cadastro avisa da solicitação; aprovada por lá, a solicitação deixa de valer', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    const { id } = await pedidoDaCarla();
    const tela = await (await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora })).text();
    assert.match(tela, /enviou a própria solicitação de estágio/);
    assert.match(tela, new RegExp(`href="/professor/estagios/novo\\?rascunho=${id}"`));

    const aprovacao = { versao_estagio: '0', orientador_id: String(orientadora), concedente_id: String(concedenteId), carga_horaria: '60',
        ano_curso: '3', atividades_previstas: ATIVIDADES, tipo_estagio: 'nao_obrigatorio' };
    assert.equal((await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora, corpo: aprovacao })).local, '/professor/dashboard');
    assert.equal(await pedidoDaCarla(), undefined);
});

test('o setor pode excluir a solicitação; o estudante envia outra', async () => {
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    const { id } = await pedidoDaCarla();
    await amb.pedir(`/professor/estagios/rascunhos/${id}/excluir`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /Solicitação excluída/);
    assert.equal((await amb.pedir('/aluno/aguardando', { como: carla })).local, '/aluno/estagio');
    await amb.pedir('/aluno/estagio', { como: carla, corpo: solicitacao() });
    assert.ok((await pedidoDaCarla()).enviado_em);
});
