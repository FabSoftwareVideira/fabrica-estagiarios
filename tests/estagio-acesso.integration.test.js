// Cadastro, perfil, curso e o que cada pessoa pode acessar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { executar } = require('../src/scripts/enviarLembretesAtividades');
const { prepararEstagio, db, requisitar, consultar, emailTeste } = require('./helpers/estagio');

prepararEstagio();

test('dashboard unifica orientandos e supervisionados na mesma tabela', async () => {
    await db.exec(`UPDATE alunos SET orientador_id=101 WHERE usuario_id=2;
        UPDATE alunos SET supervisor_id=103, orientador_id=101 WHERE usuario_id=3;`);

    const todos = await requisitar('/professor/dashboard?f=1');
    assert.equal(todos.status, 200);
    const todosHtml = await todos.text();
    assert.doesNotMatch(todosHtml, /aria-label="Filtrar por papel"/);
    assert.doesNotMatch(todosHtml, /name="papel"/);
    assert.match(todosHtml, /Orientando/);
    assert.match(todosHtml, /Supervisionado/);
    assert.match(todosHtml, /href="\/professor\/aluno\/1"/);
    assert.match(todosHtml, /href="\/professor\/aluno\/2"/);
    assert.match(todosHtml, /href="\/professor\/aluno\/3"/);
    assert.doesNotMatch(todosHtml, /href="\/professor\/dashboard\?aba=orientandos"/);
    assert.doesNotMatch(todosHtml, /href="\/professor\/dashboard\?aba=supervisionados"/);

    const legado = await requisitar('/professor/dashboard?f=1&papel=orientando');
    const legadoHtml = await legado.text();
    assert.match(legadoHtml, /href="\/professor\/aluno\/1"/);
    assert.match(legadoHtml, /href="\/professor\/aluno\/2"/);
    assert.match(legadoHtml, /href="\/professor\/aluno\/3"/);
});
test('histórico de atividades do estudante fica ao lado do calendário e limita a descrição visualmente', async () => {
    await db.exec("INSERT INTO atividades (aluno_id,data,horas,descricao) VALUES (1,'2026-11-09',2,'Descrição completa para validar o truncamento visual')");
    const resposta = await requisitar('/aluno/dashboard?aba=atividades', { user: 1 });
    assert.equal(resposta.status, 200);
    const html = await resposta.text();
    assert.match(html, /class="card atividade-calendario"/);
    assert.match(html, /<div class="atividade-layout">[\s\S]*<div class="card atividade-calendario">[\s\S]*<section class="card atividade-historico">/);
    assert.match(html, /<table class="activity-history-table">[\s\S]*<th>Descrição<\/th>/);
    assert.match(html, /class="activity-description" title="/);
});
test('cadastro de estudante exige um curso válido e guarda apenas uma opção', async () => {
    const cursos = require('../src/config/cursos').CURSOS;
    const formulario = await requisitar('/aluno/completar-cadastro', { user: 11 });
    assert.equal(formulario.status, 200);
    const html = await formulario.text();
    for (const curso of cursos) assert.ok(html.includes(curso));

    const semCurso = await requisitar('/aluno/completar-cadastro', {
        user: 11, method: 'POST', body: { nome: 'Novo estudante', matricula: '2025000011', avatarEmoji: '🐱' },
    });
    assert.equal(semCurso.status, 302);
    assert.equal((await consultar('SELECT usuario_id FROM alunos WHERE usuario_id=11')).rows.length, 0);

    const cursoInvalido = await requisitar('/aluno/completar-cadastro', {
        user: 11, method: 'POST', body: { nome: 'Novo estudante', matricula: '2025000011', curso: 'Curso inventado', avatarEmoji: '🐱' },
    });
    assert.equal(cursoInvalido.status, 302);
    assert.equal((await consultar('SELECT usuario_id FROM alunos WHERE usuario_id=11')).rows.length, 0);

    const cursoEscolhido = cursos[1];
    const cadastro = await requisitar('/aluno/completar-cadastro', {
        user: 11, method: 'POST', body: { nome: 'Novo estudante', matricula: '2025000011', curso: cursoEscolhido, avatarEmoji: '🐱' },
    });
    assert.equal(cadastro.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=11')).rows[0].curso, cursoEscolhido);
});
test('perfil permite informar ou corrigir o curso para um único curso cadastrado', async () => {
    const cursos = require('../src/config/cursos').CURSOS;
    const pagina = await requisitar('/perfil', { user: 1 });
    assert.equal(pagina.status, 200);
    const html = await pagina.text();
    for (const curso of cursos) assert.ok(html.includes(curso));

    const invalido = await requisitar('/perfil', {
        user: 1, method: 'POST', body: { nome: 'Estudante 1', matricula: '2025000001', curso: 'Curso inválido', avatarEmoji: '🐱' },
    });
    assert.equal(invalido.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso, cursos[0]);

    const alterado = await requisitar('/perfil', {
        user: 1, method: 'POST', body: { nome: 'Estudante 1', matricula: '2025000001', curso: cursos[2], avatarEmoji: '🐱' },
    });
    assert.equal(alterado.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso, cursos[2]);
});
test('orientador pode corrigir o curso; outros professores e cursos inválidos são recusados', async () => {
    const cursoInformatica = 'Curso Técnico em Informática Integrado ao Ensino Médio';
    const semPermissao = await requisitar('/professor/aluno/1/curso', {
        user: 101, method: 'POST', body: { curso: cursoInformatica },
    });
    assert.equal(semPermissao.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso,
        'Curso Técnico de Agropecuária Integrado ao Ensino Médio');

    const invalido = await requisitar('/professor/aluno/1/curso', {
        user: 102, method: 'POST', body: { curso: 'Curso não cadastrado' },
    });
    assert.equal(invalido.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso,
        'Curso Técnico de Agropecuária Integrado ao Ensino Médio');

    const atualizado = await requisitar('/professor/aluno/1/curso', {
        user: 102, method: 'POST', body: { curso: cursoInformatica },
    });
    assert.equal(atualizado.status, 302);
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso, cursoInformatica);
    const detalhes = await requisitar('/professor/aluno/1', { user: 102 });
    assert.match(await detalhes.text(), /Curso do estudante/);

    // o curso também pode ser trocado pelo formulário "Editar estágio"
    const cursoAgro = 'Curso Técnico de Agropecuária Integrado ao Ensino Médio';
    const edicao = {
        empresa: 'Empresa Exemplo', carga_horaria: '60', status: 'em_andamento', orientador_id: '102',
        dias_trabalho: ['1'], horario_inicio_1: '08:00', horario_fim_1: '12:00', curso: cursoAgro,
    };
    const outroProfessor = await requisitar('/professor/aluno/1', { user: 101, method: 'POST', body: edicao });
    assert.equal(outroProfessor.headers.get('location'), '/professor/aluno/1?aba=estagio');
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso, cursoInformatica);
    await requisitar('/professor/aluno/1', { user: 102, method: 'POST', body: edicao });
    assert.equal((await consultar('SELECT curso FROM alunos WHERE usuario_id=1')).rows[0].curso, cursoAgro);
});
test('supervisor externo só vê estudantes atribuídos e não acessa funções de professor', async () => {
    await db.exec(`UPDATE alunos SET supervisor_id=105 WHERE usuario_id=1;
        UPDATE alunos SET orientador_id=105 WHERE usuario_id=2;`);

    const dashboard = await requisitar('/professor/dashboard?f=1', { user: 105, cargo: 'supervisor' });
    assert.equal(dashboard.status, 200);
    const html = await dashboard.text();
    assert.match(html, /href="\/professor\/aluno\/1"/);
    assert.doesNotMatch(html, /href="\/professor\/aluno\/2"/);
    assert.doesNotMatch(html, /Arquivados/);
    assert.doesNotMatch(html, /arquivar/);

    const estudanteDeOutroPapel = await requisitar('/professor/aluno/2', { user: 105, cargo: 'supervisor' });
    assert.equal(estudanteDeOutroPapel.status, 403);
    const administracao = await requisitar('/professor/professores', { user: 105, cargo: 'supervisor' });
    assert.equal(administracao.status, 302);
    assert.equal(administracao.headers.get('location'), '/professor/dashboard');

    // FAA, FAPO, banca e ata (FARE) ficam fora do alcance do supervisor
    for (const rota of [
        '/professor/aluno/1/faa/pdf',
        '/professor/aluno/1/fapo',
        '/professor/aluno/1/fapo/pdf',
        '/professor/aluno/1/banca',
        '/professor/aluno/1/fare',
        '/professor/aluno/1/fare/pdf',
        '/professor/fichas',
        '/professor/bancas',
    ]) {
        const bloqueada = await requisitar(rota, { user: 105, cargo: 'supervisor' });
        assert.equal(bloqueada.status, 302, rota);
        assert.equal(bloqueada.headers.get('location'), '/professor/dashboard', rota);
    }

    // o vocabulário do supervisor usa "Supervisionados" em vez de "Alunos"
    assert.match(html, /Supervisionados/);
    const detalhe = await requisitar('/professor/aluno/1', { user: 105, cargo: 'supervisor' });
    const detalheHtml = await detalhe.text();
    assert.match(detalheHtml, /Supervisionados/);
    assert.doesNotMatch(detalheHtml, /\/faa\/pdf/);
    assert.doesNotMatch(detalheHtml, /\/fapo/);
    assert.doesNotMatch(detalheHtml, /\/fare/);
    assert.doesNotMatch(detalheHtml, /\/banca/);

    // mesmo com o estágio concluído, supervisor não vê FAA, FAPO, banca nem ata
    await db.exec("UPDATE alunos SET status='concluido' WHERE usuario_id=1");
    const concluido = await requisitar('/professor/aluno/1', { user: 105, cargo: 'supervisor' });
    const concluidoHtml = await concluido.text();
    assert.doesNotMatch(concluidoHtml, /FAA/);
    assert.doesNotMatch(concluidoHtml, /FAPO/);
    assert.doesNotMatch(concluidoHtml, /Ata da banca/);
    assert.doesNotMatch(concluidoHtml, /Agendamento da banca/);
    assert.match(concluidoHtml, /FAC/);
    assert.match(concluidoHtml, /Horas cumpridas — preencha a FAC/);

    // o painel do supervisor usa cards (sem tabela) e destaca a FAC ao cumprir as horas
    assert.match(html, /supervisionado-card/);
    assert.doesNotMatch(html, /<table/);

    // o supervisor filtra apenas por "Em andamento" ou "Concluído"
    assert.match(html, /name="situacao" value="andamento"/);
    assert.match(html, /name="situacao" value="concluido"/);
    assert.doesNotMatch(html, /name="status" value="lista_espera"/);
    assert.doesNotMatch(html, /Aguardando banca/);
    assert.doesNotMatch(html, /Lista de espera/);

    const painelConcluido = await requisitar('/professor/dashboard?f=1', { user: 105, cargo: 'supervisor' });
    const painelConcluidoHtml = await painelConcluido.text();
    assert.match(painelConcluidoHtml, /supervisionado-card/);
    assert.doesNotMatch(painelConcluidoHtml, /<table/);
    assert.match(painelConcluidoHtml, /Preencher FAC/);
    assert.match(painelConcluidoHtml, /href="\/professor\/aluno\/1\/fac"/);
    assert.doesNotMatch(painelConcluidoHtml, /Avaliações FAC/);

    // card em destaque reúne quem concluiu as horas e está com FAC pendente
    assert.match(painelConcluidoHtml, /fac-destaque/);
    assert.match(painelConcluidoHtml, /id="fac-pendentes"/);

    // filtros simplificados: em andamento esconde o concluído da lista (o destaque permanece)
    const somenteAndamento = await requisitar('/professor/dashboard?f=1&situacao=andamento', { user: 105, cargo: 'supervisor' });
    const andamentoHtml = await somenteAndamento.text();
    assert.match(andamentoHtml, /Nenhum supervisionado encontrado/);
    assert.match(andamentoHtml, /fac-destaque/);

    const somenteConcluido = await requisitar('/professor/dashboard?f=1&situacao=concluido', { user: 105, cargo: 'supervisor' });
    const concluidoFiltroHtml = await somenteConcluido.text();
    assert.match(concluidoFiltroHtml, /supervisionado-card/);
    assert.match(concluidoFiltroHtml, /Concluído/);

    // a página separada de avaliações foi removida do menu e das rotas
    const avaliacoes = await requisitar('/professor/avaliacoes', { user: 105, cargo: 'supervisor' });
    assert.equal(avaliacoes.status, 302);
    assert.equal(avaliacoes.headers.get('location'), '/professor/dashboard');

    const usuarios = require('../src/models/usuarios');
    assert.equal((await usuarios.listarProfessores()).some((p) => p.id === 105), false);
    assert.equal((await usuarios.listarSupervisores()).some((p) => p.id === 105), true);
});
test('só administrador e setor de estágios aprovam supervisor externo; supervisor pendente fica bloqueado', async () => {
    await db.exec(`INSERT INTO usuarios (id,nome,email,tipo,nome_confirmado)
        VALUES (106,'Pendente','pendente@example.test','professor',true),
               (107,'Outro Pendente','outropendente@example.test','professor',true);
        INSERT INTO professores (usuario_id,cargo,aprovado) VALUES (106,'supervisor',false),(107,'supervisor',false);`);

    const atribuicaoPendente = await requisitar('/professor/aluno/1', {
        user: 102, method: 'POST',
        body: { empresa: 'Empresa Exemplo', carga_horaria: '60', status: 'em_andamento', supervisor_id: '106', orientador_id: '102' },
    });
    assert.equal(atribuicaoPendente.status, 302);
    assert.equal((await consultar('SELECT supervisor_id FROM alunos WHERE usuario_id=1')).rows[0].supervisor_id, 101);

    const painel = await requisitar('/professor/usuarios', { user: 104 });
    const painelHtml = await painel.text();
    assert.match(painelHtml, /pendente@example\.test/);
    assert.match(painelHtml, /outropendente@example\.test/);
    const bloqueado = await requisitar('/professor/dashboard', { user: 106, cargo: 'supervisor' });
    assert.equal(bloqueado.status, 302);
    assert.equal(bloqueado.headers.get('location'), '/supervisor/pendente');
    const telaPendente = await requisitar('/supervisor/pendente', { user: 106, cargo: 'supervisor' });
    assert.equal(telaPendente.status, 200);
    assert.match(await telaPendente.text(), /Acesso de supervisor em análise/);

    const filaBloqueada = await requisitar('/professor/usuarios', { user: 106, cargo: 'supervisor' });
    assert.equal(filaBloqueada.headers.get('location'), '/supervisor/pendente');
    // supervisor externo aprovado e professor comum não veem a fila nem o aviso
    for (const [user, cargo] of [[105, 'supervisor'], [102, undefined]]) {
        const fila = await requisitar('/professor/usuarios', { user, cargo });
        assert.equal(fila.status, 302, `fila ${user}`);
        assert.doesNotMatch(await (await requisitar('/professor/dashboard', { user, cargo })).text(), /Revisar solicitações/);
    }
    let result = await consultar('SELECT aprovado FROM professores WHERE usuario_id=106');
    assert.equal(result.rows[0].aprovado, false);

    const autoAprovacao = await requisitar('/professor/usuarios/106/aprovar', { user: 106, cargo: 'supervisor', method: 'POST' });
    assert.equal(autoAprovacao.status, 302);
    result = await consultar('SELECT aprovado FROM professores WHERE usuario_id=106');
    assert.equal(result.rows[0].aprovado, false);

    // outro supervisor externo e um orientador comum não aprovam ninguém
    for (const [user, cargo] of [[105, 'supervisor'], [102, undefined]]) {
        for (const rota of ['/professor/usuarios/106/aprovar', '/professor/supervisores/106/aprovar']) {
            assert.equal((await requisitar(rota, { user, cargo, method: 'POST' })).status, 302);
        }
    }
    result = await consultar('SELECT aprovado FROM professores WHERE usuario_id=106');
    assert.equal(result.rows[0].aprovado, false);

    const aprovado = await requisitar('/professor/usuarios/106/aprovar', { user: 104, cargo: 'admin', method: 'POST' });
    assert.equal(aprovado.status, 302);
    assert.equal(aprovado.headers.get('location'), '/professor/usuarios');
    result = await consultar('SELECT aprovado FROM professores WHERE usuario_id=106');
    assert.equal(result.rows[0].aprovado, true);
    // o setor de estágios vê a fila e também aprova
    await db.exec('UPDATE professores SET papel_servidor=true WHERE usuario_id=103');
    assert.match(await (await requisitar('/professor/usuarios', { user: 103 })).text(), /outropendente@example[.]test/);
    const aprovadoPeloSetor = await requisitar('/professor/usuarios/107/aprovar', { user: 103, method: 'POST' });
    assert.equal(aprovadoPeloSetor.status, 302);
    result = await consultar('SELECT aprovado FROM professores WHERE usuario_id=107');
    assert.equal(result.rows[0].aprovado, true);

    const atribuicaoComoOrientador = await requisitar('/professor/aluno/1', {
        user: 102, method: 'POST',
        body: { empresa: 'Empresa Exemplo', carga_horaria: '60', status: 'em_andamento', supervisor_id: '101', orientador_id: '105' },
    });
    assert.equal(atribuicaoComoOrientador.status, 302);
    assert.equal((await consultar('SELECT orientador_id FROM alunos WHERE usuario_id=1')).rows[0].orientador_id, 102);
});
test('conta externa não escolhe perfil nem solicita acesso de supervisor', async () => {
    const antiga = await requisitar('/acesso/perfil', {
        user: 11, method: 'POST',
        body: { tipo: 'supervisor', empresa: 'Empresa Externa', funcao: 'Engenheira de Produção' },
    });
    assert.equal(antiga.status, 302);
    assert.equal(antiga.headers.get('location'), '/login');
    assert.equal((await consultar('SELECT tipo FROM usuarios WHERE id=11')).rows[0].tipo, 'aluno');
    assert.equal((await consultar('SELECT 1 FROM professores WHERE usuario_id=11')).rows.length, 0);
});
test('aprovação e edição salvam a escala semanal e rejeitam jornadas acima de 6 horas', async () => {
    await db.exec("UPDATE alunos SET status='lista_espera' WHERE usuario_id=1");
    const resposta = await requisitar('/professor/cadastro-aluno/1', {
        user: 104, method: 'POST',
        body: {
            empresa: 'Empresa Exemplo',
            carga_horaria: '60',
            orientador_id: '102',
            dias_trabalho: ['1', '6'],
            horario_inicio_1: '08:00',
            horario_fim_1: '12:00',
            horario_inicio_6: '09:00',
            horario_fim_6: '14:00',
        },
    });
    assert.equal(resposta.status, 302);
    assert.deepEqual((await consultar('SELECT horario_trabalho FROM alunos WHERE usuario_id=1')).rows[0].horario_trabalho, {
        1: { inicio: '08:00', fim: '12:00' },
        6: { inicio: '09:00', fim: '14:00' },
    });
    const dashboard = await requisitar('/aluno/dashboard?aba=atividades', { user: 1 });
    assert.equal(dashboard.status, 200);
    assert.match(await dashboard.text(), /Dia planejado/);
    const novaAtividade = await requisitar('/aluno/nova-atividade', { user: 1 });
    assert.equal(novaAtividade.status, 200);
    assert.match(await novaAtividade.text(), /Segunda-feira, 08:00–12:00/);

    await requisitar('/professor/aluno/1', {
        user: 102, method: 'POST',
        body: {
            empresa: 'Empresa Exemplo',
            carga_horaria: '60',
            dias_trabalho: ['2'],
            horario_inicio_2: '08:00',
            horario_fim_2: '14:01',
        },
    });
    assert.deepEqual((await consultar('SELECT horario_trabalho FROM alunos WHERE usuario_id=1')).rows[0].horario_trabalho, {
        1: { inicio: '08:00', fim: '12:00' },
        6: { inicio: '09:00', fim: '14:00' },
    });
});

test('vínculo Google: e-mail igual não assume conta já vinculada; trocar o e-mail libera novo vínculo', async () => {
    const usuarios = require('../src/models/usuarios');
    const googleDe = async (id) => (await consultar('SELECT google_id FROM usuarios WHERE id=$1', [id])).rows[0].google_id;

    assert.equal((await usuarios.vincularGoogleId(1, 'google-original', null)).google_id, 'google-original');
    assert.equal(await usuarios.vincularGoogleId(1, 'google-de-outra-pessoa', null), null);
    assert.equal(await googleDe(1), 'google-original');

    // corrigir só o nome (ou a caixa do e-mail) mantém o vínculo
    await usuarios.atualizarDadosAdmin(1, 'Estudante Corrigido', 'ALUNO1@example.test');
    assert.equal(await googleDe(1), 'google-original');
    // trocar o e-mail desfaz o vínculo antigo e permite vincular a conta nova
    await usuarios.atualizarDadosAdmin(1, 'Estudante Corrigido', 'novo.email@example.test');
    assert.equal(await googleDe(1), null);
    assert.equal((await usuarios.vincularGoogleId(1, 'google-novo', null)).google_id, 'google-novo');
});
test('perfil guarda as preferências de e-mail e o lembrete respeita a escolha do estudante', async () => {
    const cursos = require('../src/config/cursos').CURSOS;
    const prefs = async (id) => (await consultar('SELECT receber_email_bancas AS bancas, receber_lembretes_atividades AS lembretes FROM usuarios WHERE id=$1', [id])).rows[0];
    assert.deepEqual(await prefs(1), { bancas: true, lembretes: true });
    assert.match(await (await requisitar('/perfil', { user: 1 })).text(), /E-mails da plataforma/);

    // caixas desmarcadas não chegam no formulário: o estudante deixa de receber os dois
    const base = { nome: 'Estudante 1', matricula: '2025000001', curso: cursos[0] };
    await requisitar('/perfil', { user: 1, method: 'POST', body: base });
    assert.deepEqual(await prefs(1), { bancas: false, lembretes: false });
    await db.exec("UPDATE alunos SET relatorio_atualizado_em = NOW() WHERE usuario_id > 1");
    const enviadas = [];
    assert.deepEqual(await executar(emailTeste(enviadas)), { enviados: 0, falhas: 0 });

    await requisitar('/perfil', { user: 1, method: 'POST', body: { ...base, receber_lembretes_atividades: 'on' } });
    assert.deepEqual(await prefs(1), { bancas: false, lembretes: true });
    assert.equal((await executar(emailTeste(enviadas))).enviados, 1);

    // professor: escolhe só os avisos de banca; o lembrete de atividades não se aplica a ele
    await requisitar('/perfil', { user: 101, method: 'POST', body: { nome: 'Professor 101' } });
    assert.deepEqual(await prefs(101), { bancas: false, lembretes: true });
    await requisitar('/perfil', { user: 101, method: 'POST', body: { nome: 'Professor 101', receber_email_bancas: 'on' } });
    assert.deepEqual(await prefs(101), { bancas: true, lembretes: true });
});
