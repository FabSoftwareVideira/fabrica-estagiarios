// Acompanhamento, papéis, página de Administração e breadcrumbs.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { prepararEstagio, db, requisitar, consultar } = require('./helpers/estagio');

prepararEstagio();

test('acompanhamento: só o administrador vê; totais por curso, etapas, pendências e filtros', async () => {
    const info = 'Curso Técnico em Informática Integrado ao Ensino Médio';
    await db.exec(`UPDATE alunos SET relatorio_atualizado_em = NOW();
        UPDATE alunos SET status = 'lista_espera', orientador_id = NULL, supervisor_id = NULL WHERE usuario_id = 2;
        UPDATE alunos SET status = 'concluido', curso = '${info}', carga_horaria = 60 WHERE usuario_id IN (3, 4);
        UPDATE alunos SET encerrado_em = NOW() WHERE usuario_id = 4;
        UPDATE alunos SET arquivado = true WHERE usuario_id = 5;
        UPDATE alunos SET curso = NULL, supervisor_id = NULL, relatorio_atualizado_em = NOW() - INTERVAL '9 days' WHERE usuario_id = 6;
        INSERT INTO atividades (aluno_id, data, horas, descricao, status_validacao) VALUES
            (1, '2026-03-02', 4, 'Pendente de validação', 'pendente'), (3, '2026-03-03', 30, 'Validada', 'validada');
        UPDATE alunos SET relatorio_atualizado_em = NOW() WHERE usuario_id IN (1, 3);`);

    const comum = await requisitar('/professor/acompanhamento', { user: 102 });
    assert.equal(comum.status, 302);
    assert.equal(comum.headers.get('location'), '/professor/dashboard');

    const modelo = require('../src/models/acompanhamento');
    const todos = await modelo.listarEstudantes();
    const { geral, cursos } = modelo.resumir(todos);
    assert.equal(geral.total, 9); // o arquivado fica de fora
    assert.deepEqual(geral.etapas, { lista_espera: 1, em_andamento: 6, aguardando_banca: 1, aguardando_ata: 1, encerrado: 0, desligado: 0 });
    const porNome = Object.fromEntries(cursos.map((c) => [c.nome, c]));
    assert.equal(porNome['Informática'].total, 2);
    assert.equal(porNome['Informática'].progressoMedio, 25); // 50% e 0%
    assert.equal(porNome['Eletroeletrônica'].total, 0);
    assert.equal(porNome['Curso não informado'].total, 1);

    const pendencias = Object.fromEntries(todos.map((a) => [a.usuario_id, a.pendencias]));
    assert.deepEqual(pendencias[1], ['4h aguardando validação']);
    assert.deepEqual(pendencias[2], ['O estudante ainda não enviou o cadastro do estágio']);
    assert.deepEqual(pendencias[3], ['Banca não agendada', 'Relatório de estágio não enviado', 'Terminou há 0 dias e ainda não apresentou à banca (faltam 60 dias do prazo de 60)']);
    assert.deepEqual(pendencias[4], ['O orientador ainda não publicou a ata no SIPAC']);
    assert.deepEqual(pendencias[6], ['Curso não informado', 'Sem supervisor', 'Sem registrar há 9 dias']);
    assert.deepEqual(pendencias[7], []);
    assert.equal(geral.comPendencias, 5);

    const pagina = await requisitar('/professor/acompanhamento', { user: 104 });
    assert.equal(pagina.status, 200);
    const html = await pagina.text();
    assert.match(html, /Acompanhamento dos estágios/);
    assert.match(html, /Estudante 6/); assert.doesNotMatch(html, /Estudante 5</);

    const filtrada = await (await requisitar('/professor/acompanhamento?etapa=aguardando_banca&curso=' + encodeURIComponent(info), { user: 104 })).text();
    assert.match(filtrada, /Estudante 3</); assert.doesNotMatch(filtrada, /Estudante 4</); assert.doesNotMatch(filtrada, /Estudante 1</);
    const soPendencias = await (await requisitar('/professor/acompanhamento?pendencias=1', { user: 104 })).text();
    assert.match(soPendencias, /Estudante 6</); assert.doesNotMatch(soPendencias, /Estudante 7</);
    const menuAdmin = await (await requisitar('/professor/dashboard', { user: 104 })).text();
    assert.doesNotMatch(menuAdmin, /href="\/professor\/acompanhamento" class="nav-link/);
    const painelAdmin = await (await requisitar('/professor/administracao', { user: 104 })).text();
    assert.match(painelAdmin, /href="\/professor\/acompanhamento" class="action-card"/);
    // o card de adicionar usuário é redundante com "Gerenciar usuários"
    assert.doesNotMatch(painelAdmin, /href="\/professor\/usuarios\/novo" class="action-card"/);
});
test('papéis acumuláveis: o administrador combina servidor, orientador, supervisor e administrador', async () => {
    const usuarios = require('../src/models/usuarios');
    const papeis = async (id) => (await consultar('SELECT cargo, papel_servidor AS servidor, papel_orientador AS orientador, papel_supervisor AS supervisor FROM professores WHERE usuario_id=$1', [id])).rows[0];
    const definir = (id, lista, user = 104) => requisitar(`/professor/usuarios/${id}/papeis`, { user, method: 'POST', body: { papeis: lista } });

    // por padrão, toda conta interna pode orientar e supervisionar
    assert.deepEqual(await papeis(103), { cargo: 'comum', servidor: false, orientador: true, supervisor: true });

    // conta cadastrada como servidor entra só com esse papel
    await requisitar('/professor/usuarios', { user: 104, method: 'POST', body: { nome: 'Servidora Nova', email: 'servidora@example.test', tipo: 'servidor' } });
    const nova = (await consultar("SELECT id FROM usuarios WHERE email='servidora@example.test'")).rows[0].id;
    assert.deepEqual(await papeis(nova), { cargo: 'comum', servidor: true, orientador: false, supervisor: false });

    // só o administrador define papéis, nunca os próprios, e ao menos um é obrigatório
    assert.equal((await definir(103, ['servidor'], 102)).headers.get('location'), '/professor/dashboard');
    await definir(104, ['orientador']);
    assert.equal((await papeis(104)).cargo, 'admin');
    await definir(103, []);
    assert.deepEqual(await papeis(103), { cargo: 'comum', servidor: false, orientador: true, supervisor: true });
    await definir(105, ['servidor']); // supervisor externo não acumula papéis
    assert.equal((await papeis(105)).cargo, 'supervisor');

    // papel com estudantes em aberto não pode ser retirado (102 orienta, 101 supervisiona)
    await definir(102, ['servidor', 'supervisor']);
    assert.equal((await papeis(102)).orientador, true);
    await definir(101, ['orientador']);
    assert.equal((await papeis(101)).supervisor, true);

    // 103 passa a ser só servidor: abre no acompanhamento e não tem a tela de alunos
    await definir(103, ['servidor']);
    assert.deepEqual(await papeis(103), { cargo: 'comum', servidor: true, orientador: false, supervisor: false });
    assert.equal((await requisitar('/professor/inicio', { user: 103 })).headers.get('location'), '/professor/acompanhamento');
    assert.equal((await requisitar('/professor/dashboard', { user: 103 })).headers.get('location'), '/professor/acompanhamento');
    const acompanhamento = await requisitar('/professor/acompanhamento', { user: 103 });
    assert.equal(acompanhamento.status, 200);
    const htmlServidor = await acompanhamento.text();
    assert.match(htmlServidor, /Estudante 1</); assert.match(htmlServidor, /Estudante 9</);
    assert.match(htmlServidor, /href="\/professor\/acompanhamento" class="nav-link/);
    assert.match(htmlServidor, /class="nav-user-dropdown"/);
    assert.match(htmlServidor, /href="\/perfil" class="nav-user-item"/);
    assert.match(htmlServidor, /href="\/logout" class="nav-user-item/);
    assert.doesNotMatch(htmlServidor, /href="\/professor\/dashboard" class="nav-link/);
    // o setor de estágios tem a própria Administração, no menu do perfil (não na barra)
    assert.match(htmlServidor, /href="\/professor\/administracao" class="nav-user-item"/);
    assert.doesNotMatch(htmlServidor, /href="\/professor\/administracao" class="nav-link/);
    assert.equal((await requisitar('/professor/aluno/1', { user: 103 })).status, 200);
    // o setor de estágios também cadastra usuários
    assert.equal((await requisitar('/professor/usuarios/novo', { user: 103 })).status, 200);
    // busca por nome dentro do acompanhamento
    const busca = await (await requisitar('/professor/acompanhamento?q=' + encodeURIComponent('estudante 10'), { user: 103 })).text();
    assert.match(busca, /Estudante 10</); assert.doesNotMatch(busca, /Estudante 2</);

    // quem não é orientador nem supervisor não aparece nem é aceito nesses campos
    assert.equal((await usuarios.listarProfessores()).some((p) => p.id === 103), false);
    assert.equal((await usuarios.listarSupervisoresInternos()).some((p) => p.id === 103), false);
    const edicao = { empresa: 'Empresa Exemplo', carga_horaria: '60', status: 'em_andamento',
        dias_trabalho: ['1'], horario_inicio_1: '08:00', horario_fim_1: '12:00' };
    await requisitar('/professor/aluno/1', { user: 104, method: 'POST', body: { ...edicao, orientador_id: '103', supervisor_id: '101' } });
    await requisitar('/professor/aluno/1', { user: 104, method: 'POST', body: { ...edicao, orientador_id: '102', supervisor_id: '103' } });
    const responsaveis = (await consultar('SELECT orientador_id, supervisor_id FROM alunos WHERE usuario_id=1')).rows[0];
    assert.deepEqual([responsaveis.orientador_id, responsaveis.supervisor_id], [102, 101]);

    // servidor + orientador + administrador ao mesmo tempo
    await definir(103, ['admin', 'servidor', 'orientador']);
    assert.deepEqual(await papeis(103), { cargo: 'admin', servidor: true, orientador: true, supervisor: false });
    assert.equal((await usuarios.listarProfessores()).some((p) => p.id === 103), true);
    assert.equal((await requisitar('/professor/inicio', { user: 103 })).headers.get('location'), '/professor/acompanhamento');
    assert.equal((await requisitar('/professor/dashboard', { user: 103 })).status, 200);
    assert.equal((await requisitar('/professor/usuarios/novo', { user: 103 })).status, 200);
    // como também é administrador, o Acompanhamento sai do menu e passa a viver na Administração
    const painelAdminServidor = await (await requisitar('/professor/administracao', { user: 103 })).text();
    assert.doesNotMatch(painelAdminServidor, /href="\/professor\/acompanhamento" class="nav-link/);
    assert.match(painelAdminServidor, /href="\/professor\/acompanhamento" class="action-card"/);

    // professor comum: começa na tela de alunos e não acessa o acompanhamento
    assert.equal((await requisitar('/professor/inicio', { user: 101 })).headers.get('location'), '/professor/dashboard');
    assert.equal((await requisitar('/professor/acompanhamento', { user: 101 })).headers.get('location'), '/professor/dashboard');

    // a tela de usuários mostra os papéis e o editor
    const tela = await (await requisitar('/professor/usuarios?tipo=servidor', { user: 104 })).text();
    assert.match(tela, /Servidor \(setor de estágios\)/); assert.match(tela, /Editar dados e papéis/);
});
test('administração separada: página própria, cadastro com papéis e edição de dados dos usuários', async () => {
    const cursos = require('../src/config/cursos').CURSOS;
    const linha = async (sql, params) => (await consultar(sql, params)).rows[0];

    // página própria, só para administradores; a aba antiga redireciona
    assert.equal((await requisitar('/professor/administracao', { user: 104 })).status, 200);
    assert.equal((await requisitar('/professor/administracao', { user: 102 })).headers.get('location'), '/professor/dashboard');
    assert.equal((await requisitar('/professor/dashboard?aba=administracao', { user: 104 })).headers.get('location'), '/professor/administracao');
    const painel = await (await requisitar('/professor/dashboard', { user: 104 })).text();
    assert.doesNotMatch(painel, /class="tab /);
    // administração saiu da barra principal e vive no menu do perfil
    assert.doesNotMatch(painel, /href="\/professor\/administracao" class="nav-link/);
    assert.match(painel, /href="\/professor\/administracao" class="nav-user-item"/);

    // cadastro de conta interna com vários papéis de uma vez
    const novo = await (await requisitar('/professor/usuarios/novo', { user: 104 })).text();
    assert.match(novo, /Professor ou servidor/); assert.match(novo, /name="papeis" value="supervisor"/);
    assert.match(novo, /user-form-layout/); assert.match(novo, /Resumo da conta/);
    await requisitar('/professor/usuarios', { user: 104, method: 'POST', body: { nome: 'Paula Interna', email: 'Paula@Example.test', tipo: 'interno', papeis: ['servidor', 'supervisor', 'admin'] } });
    const paula = await linha("SELECT u.id, u.email, p.cargo, p.papel_servidor AS servidor, p.papel_orientador AS orientador, p.papel_supervisor AS supervisor FROM usuarios u JOIN professores p ON p.usuario_id=u.id WHERE LOWER(u.email)='paula@example.test'");
    assert.deepEqual([paula.email, paula.cargo, paula.servidor, paula.orientador, paula.supervisor], ['paula@example.test', 'admin', true, false, true]);
    // conta interna sem papel é recusada
    await requisitar('/professor/usuarios', { user: 104, method: 'POST', body: { nome: 'Sem Papel', email: 'sempapel@example.test', tipo: 'interno' } });
    assert.equal((await consultar("SELECT 1 FROM usuarios WHERE email='sempapel@example.test'")).rows.length, 0);

    // edição: só administrador; nome, e-mail e papéis de uma conta interna
    assert.equal((await requisitar(`/professor/usuarios/${paula.id}/editar`, { user: 102 })).headers.get('location'), '/professor/dashboard');
    const tela = await (await requisitar(`/professor/usuarios/${paula.id}/editar`, { user: 104 })).text();
    assert.match(tela, /value="Paula Interna"/); assert.match(tela, /Salvar alterações/);
    const editar = (id, body, user = 104) => requisitar(`/professor/usuarios/${id}`, { user, method: 'POST', body });
    assert.equal((await editar(paula.id, { nome: 'Paula Souza', email: 'paula.souza@example.test', papeis: ['orientador'] })).headers.get('location'), '/professor/usuarios');
    assert.deepEqual(await linha('SELECT u.nome, u.email, p.cargo, p.papel_servidor AS servidor, p.papel_orientador AS orientador, p.papel_supervisor AS supervisor FROM usuarios u JOIN professores p ON p.usuario_id=u.id WHERE u.id=$1', [paula.id]),
        { nome: 'Paula Souza', email: 'paula.souza@example.test', cargo: 'comum', servidor: false, orientador: true, supervisor: false });
    // e-mail de outra pessoa e conta sem papéis são recusados
    await editar(paula.id, { nome: 'Paula Souza', email: 'orientador@example.test', papeis: ['orientador'] });
    await editar(paula.id, { nome: 'Paula Souza', email: 'paula.souza@example.test' });
    assert.deepEqual(await linha('SELECT email, papel_orientador AS orientador FROM usuarios u JOIN professores p ON p.usuario_id=u.id WHERE u.id=$1', [paula.id]),
        { email: 'paula.souza@example.test', orientador: true });
    // papel com estudantes em aberto não sai pela edição (102 orienta)
    await editar(102, { nome: 'Orientador Teste', email: 'orientador@example.test', papeis: ['supervisor'] });
    assert.equal((await linha('SELECT papel_orientador AS orientador FROM professores WHERE usuario_id=102')).orientador, true);
    // o administrador edita os próprios dados, mas não os próprios papéis
    await editar(104, { nome: 'Admin Renomeado', email: 'admin@example.test', papeis: ['orientador'] });
    assert.deepEqual(await linha('SELECT u.nome, p.cargo FROM usuarios u JOIN professores p ON p.usuario_id=u.id WHERE u.id=104'), { nome: 'Admin Renomeado', cargo: 'admin' });

    // estudante: matrícula e curso; matrícula de outro estudante é recusada
    await editar(1, { nome: 'Estudante Um', email: 'aluno1@example.test', matricula: '2025009001', curso: cursos[2] });
    assert.deepEqual(await linha('SELECT u.nome, a.matricula, a.curso FROM usuarios u JOIN alunos a ON a.usuario_id=u.id WHERE u.id=1'), { nome: 'Estudante Um', matricula: '2025009001', curso: cursos[2] });
    await editar(2, { nome: 'Estudante 2', email: 'aluno2@example.test', matricula: '2025009001', curso: cursos[0] });
    assert.notEqual((await linha('SELECT matricula FROM alunos WHERE usuario_id=2')).matricula, '2025009001');

    // supervisor externo: empresa e função
    await editar(105, { nome: 'Supervisor Externo', email: 'externo@example.test', empresa: 'Nova Empresa', funcao: 'Gerente' });
    assert.deepEqual(await linha('SELECT cargo, empresa_externa, funcao_externa FROM professores WHERE usuario_id=105'), { cargo: 'supervisor', empresa_externa: 'Nova Empresa', funcao_externa: 'Gerente' });

    // quem é só administrador começa na administração e não tem a tela de alunos
    await requisitar('/professor/usuarios/103/papeis', { user: 104, method: 'POST', body: { papeis: ['admin'] } });
    assert.equal((await requisitar('/professor/inicio', { user: 103 })).headers.get('location'), '/professor/administracao');
    assert.equal((await requisitar('/professor/dashboard', { user: 103 })).headers.get('location'), '/professor/administracao');
    const menu = await (await requisitar('/professor/administracao', { user: 103 })).text();
    assert.doesNotMatch(menu, /href="\/professor\/dashboard" class="nav-link/);
    assert.doesNotMatch(menu, /href="\/professor\/fichas" class="nav-link/);
    assert.doesNotMatch(menu, /href="\/professor\/acompanhamento" class="nav-link/);
    assert.match(menu, /href="\/professor\/acompanhamento" class="action-card"/);
    // o menu do perfil reúne perfil, administração e sair
    assert.match(menu, /class="nav-user-dropdown"/);
    assert.match(menu, /href="\/professor\/administracao" class="nav-user-item"/);
    assert.match(menu, /href="\/logout" class="nav-user-item/);
    assert.equal((await requisitar('/professor/fichas', { user: 103 })).headers.get('location'), '/professor/inicio');
    const internos = await (await requisitar('/professor/usuarios?tipo=professor', { user: 104 })).text();
    assert.match(internos, /outro@example\.test/);
});
test('breadcrumbs seguem as seções do menu: administração não vira raiz de alunos e fichas', async () => {
    const trilha = async (rota, user) => {
        const html = await (await requisitar(rota, { user })).text();
        const nav = html.match(/<nav class="breadcrumb"[\s\S]*?<\/nav>/);
        assert.ok(nav, `sem breadcrumb em ${rota}`);
        return [...nav[0].matchAll(/<(?:a href="([^"]*)"|span aria-current="page")>([^<]*)</g)].map((m) => m[1] ? `${m[2]}→${m[1]}` : m[2]);
    };
    // administrador que também orienta (104 tem papéis padrão)
    assert.deepEqual(await trilha('/professor/dashboard', 104), ['Estagiários']);
    assert.deepEqual(await trilha('/professor/fichas', 104), ['Fichas']);
    assert.deepEqual(await trilha('/professor/bancas', 104), ['Agenda de bancas']);
    assert.deepEqual(await trilha('/perfil', 104), ['Início→/professor/inicio', 'Meu perfil']);
    assert.deepEqual(await trilha('/professor/administracao', 104), ['Administração']);
    assert.deepEqual(await trilha('/professor/usuarios', 104), ['Administração→/professor/administracao', 'Usuários']);
    // aprovar cadastro da lista de espera é do setor de estágios: o professor comum é recusado
    await db.exec("UPDATE alunos SET status='lista_espera', orientador_id=NULL, supervisor_id=NULL WHERE usuario_id=2");
    assert.equal((await requisitar('/professor/cadastro-aluno/2', { user: 102 })).headers.get('location'), '/professor/dashboard');
    assert.deepEqual(await trilha('/professor/aluno/1', 102), ['Estagiários→/professor/dashboard', 'Estudante 1']);
    // quem é só servidor chega aos estudantes pelo acompanhamento
    await requisitar('/professor/usuarios/103/papeis', { user: 104, method: 'POST', body: { papeis: ['servidor'] } });
    assert.deepEqual(await trilha('/professor/aluno/1', 103), ['Acompanhamento→/professor/acompanhamento', 'Estudante 1']);
    // estudante
    assert.deepEqual(await trilha('/aluno/dashboard?aba=fichas', 1), ['Início→/aluno/dashboard', 'Fichas']);
});

test('acompanhamento: lista de estudantes com ordenação, paginação e roscas por curso', async () => {
    // 20 estudantes a mais para passar de uma página (15 por página)
    await db.exec(`INSERT INTO usuarios (id,nome,email,tipo,nome_confirmado)
        SELECT n, 'Extra ' || LPAD(n::text, 3, '0'), 'extra' || n || '@example.test', 'aluno', true FROM generate_series(301,320) n;
        INSERT INTO alunos (usuario_id,status,curso) SELECT n,'lista_espera','Curso Técnico em Informática Integrado ao Ensino Médio' FROM generate_series(301,320) n;`);
    const nomes = (html) => [...html.matchAll(/<a href="\/professor\/(?:aluno|cadastro-aluno)\/\d+"><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    const pagina = async (query) => (await requisitar('/professor/acompanhamento' + query, { user: 104 })).text();

    const p1 = await pagina('');
    assert.equal(nomes(p1).length, 15);
    assert.match(p1, /Mostrando 1–15 de 30/);
    assert.match(p1, /aria-sort="ascending"/);
    const p2 = await pagina('?pagina=2');
    assert.equal(nomes(p2).length, 15);
    assert.match(p2, /Mostrando 16–30 de 30/);
    assert.deepEqual([...nomes(p1), ...nomes(p2)], [...nomes(p1), ...nomes(p2)].slice().sort((a, b) => a.localeCompare(b, 'pt-BR')));
    // página além do fim cai na última; filtro mantém a ordenação e volta para a página 1
    assert.match(await pagina('?pagina=99'), /Mostrando 16–30 de 30/);
    const desc = await pagina('?ordenar=nome&dir=desc');
    assert.equal(nomes(desc)[0], 'Extra 320');
    const filtrado = await pagina('?ordenar=nome&dir=desc&etapa=lista_espera');
    assert.match(filtrado, /Mostrando 1–15 de 20/);
    assert.match(filtrado, /href="\/professor\/acompanhamento\?etapa=lista_espera&amp;dir=desc&amp;pagina=2#estudantes"/);
    // por etapa: lista de espera vem antes de em andamento
    const porEtapa = nomes(await pagina('?ordenar=etapa'));
    assert.ok(porEtapa[0].startsWith('Extra'));

    // uma rosca por curso, com o total no centro
    assert.match(p1, /aria-label="Informática: Lista de espera: 20, Em andamento: 0/);
    assert.match(p1, /class="acomp-rosca-total">20</);
});
