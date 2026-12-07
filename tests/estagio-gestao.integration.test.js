// Arquivamento, acesso às fichas, gestão e exclusão de contas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');
const { prepararEstagio, db, requisitar, consultar, raiz } = require('./helpers/estagio');

prepararEstagio();

test('painel só exibe arquivamento para lista de espera e encerrado, também para admins', async () => {
    const renderAcoes = (status, encerradoEm, cargo = 'comum') => ejs.renderFile(
        path.join(raiz, 'src/views/partials/aluno_acoes.ejs'),
        { a: { usuario_id: 1, status, encerrado_em: encerradoEm, arquivado: false }, user: { id: 101, cargo }, icone: () => '' }
    );
    for (const [status, encerradoEm, cargo, esperado] of [
        ['lista_espera', null, 'comum', true],
        ['em_andamento', null, 'comum', false],
        ['concluido', null, 'comum', false],
        ['concluido', '2026-11-09', 'comum', true],
        ['em_andamento', null, 'admin', false],
        ['lista_espera', null, 'admin', true],
    ]) {
        const html = await renderAcoes(status, encerradoEm, cargo);
        assert.equal(html.includes('/arquivar'), esperado, `${cargo}: ${status}, encerrado=${Boolean(encerradoEm)}`);
    }
});
test('arquivamento: professor comum só arquiva lista de espera ou estágio encerrado; a gestão arquiva qualquer status', async () => {
    await db.exec(`UPDATE alunos SET status='lista_espera' WHERE usuario_id=2;
        UPDATE alunos SET status='concluido' WHERE usuario_id IN (3,4,6);
        UPDATE alunos SET encerrado_em=NOW() WHERE usuario_id=4;`);

    for (const id of [1, 3]) {
        const resposta = await requisitar(`/professor/aluno/${id}/arquivar`, { method: 'POST' });
        assert.equal(resposta.status, 302);
        assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=$1', [id])).rows[0].arquivado, false);
    }

    for (const id of [2, 4]) {
        const resposta = await requisitar(`/professor/aluno/${id}/arquivar`, { method: 'POST' });
        assert.equal(resposta.status, 302);
        assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=$1', [id])).rows[0].arquivado, true);
    }

    for (const id of [5, 6]) {
        const resposta = await requisitar(`/professor/aluno/${id}/arquivar`, { method: 'POST', user: 104 });
        assert.equal(resposta.status, 302);
        assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=$1', [id])).rows[0].arquivado, true);
    }

    // professor sem vínculo com o estudante não arquiva nem desarquiva
    await db.exec("UPDATE alunos SET status='concluido', encerrado_em=NOW() WHERE usuario_id=7");
    await requisitar('/professor/aluno/7/arquivar', { method: 'POST', user: 103 });
    assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=7')).rows[0].arquivado, false);
    await requisitar('/professor/aluno/2/desarquivar', { method: 'POST', user: 103 });
    assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=2')).rows[0].arquivado, true);
    await requisitar('/professor/aluno/2/desarquivar', { method: 'POST' });
    assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=2')).rows[0].arquivado, false);
    // a lista de espera é do setor de estágios: professor sem vínculo não arquiva
    await db.exec("UPDATE alunos SET status='lista_espera', orientador_id=NULL, supervisor_id=NULL WHERE usuario_id=8");
    await requisitar('/professor/aluno/8/arquivar', { method: 'POST', user: 103 });
    assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=8')).rows[0].arquivado, false);
    await requisitar('/professor/aluno/8/arquivar', { method: 'POST', user: 104 });
    assert.equal((await consultar('SELECT arquivado FROM alunos WHERE usuario_id=8')).rows[0].arquivado, true);
});
test('dados e fichas do estudante só abrem para responsáveis, banca e gestão; carga horária é validada', async () => {
    const rotas = ['/professor/aluno/1', '/professor/aluno/1/ficha-acompanhamento', '/professor/aluno/1/banca'];
    for (const rota of rotas) {
        const semVinculo = await requisitar(rota, { user: 103 });
        assert.ok([302, 403].includes(semVinculo.status), `${rota}: ${semVinculo.status}`);
        for (const user of [101, 102, 104]) {
            assert.equal((await requisitar(rota, { user, cargo: user === 104 ? 'admin' : undefined })).status, 200, `${rota} para ${user}`);
        }
    }
    assert.equal((await requisitar('/professor/aluno/1/faa/pdf', { user: 103 })).headers.get('location'), '/professor/inicio');

    // avaliador da banca consulta o estudante
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;
        INSERT INTO bancas (aluno_id,orientador_id,avaliador_1_id,avaliador_2_id,data,hora_inicio,hora_fim,sala,situacao,atualizado_por)
        VALUES (1,102,103,104,'2030-01-10','09:00','10:00','Sala 1','agendada',102)`);
    assert.equal((await requisitar('/professor/aluno/1', { user: 103 })).status, 200);

    // carga horária: só horas inteiras de 1 a 9999
    for (const carga of ['0', '-5', 'abc', '10.5', '100000']) {
        await requisitar('/professor/aluno/2', { user: 102, method: 'POST',
            body: { empresa: 'Empresa Exemplo', carga_horaria: carga, orientador_id: '102' } });
        const linha = (await consultar('SELECT carga_horaria, status FROM alunos WHERE usuario_id=2')).rows[0];
        assert.equal(linha.carga_horaria, 60, `carga ${carga}`);
        assert.equal(linha.status, 'em_andamento');
    }
    // identificadores inválidos na URL viram 404, sem chegar ao banco
    for (const rota of ['/professor/aluno/abc', '/professor/aluno/0', '/professor/aluno/99999999999', '/professor/aluno/1%27',
        '/professor/usuarios/x/editar', '/professor/aluno/1/atividade/x/validar']) {
        assert.equal((await requisitar(rota, { user: 104, cargo: 'admin', method: rota.endsWith('validar') ? 'POST' : 'GET' })).status, 404, rota);
    }
    assert.equal((await requisitar('/professor/usuarios/novo', { user: 104, cargo: 'admin' })).status, 200);
    // nome e empresa têm limite de tamanho
    await requisitar('/professor/aluno/2', { user: 102, method: 'POST',
        body: { empresa: 'E'.repeat(201), carga_horaria: '60', orientador_id: '102' } });
    assert.equal((await consultar('SELECT empresa FROM alunos WHERE usuario_id=2')).rows[0].empresa, 'Empresa Exemplo');
    await requisitar('/perfil', { user: 102, method: 'POST', body: { nome: 'N'.repeat(151) } });
    assert.equal((await consultar('SELECT nome FROM usuarios WHERE id=102')).rows[0].nome, 'Orientador Teste');

    await db.exec("UPDATE alunos SET status='lista_espera', orientador_id=NULL WHERE usuario_id=3");
    await requisitar('/professor/cadastro-aluno/3', { user: 103, method: 'POST',
        body: { empresa: 'Empresa Exemplo', carga_horaria: '0', orientador_id: '102' } });
    assert.equal((await consultar('SELECT status FROM alunos WHERE usuario_id=3')).rows[0].status, 'lista_espera');
});
test('painel único cadastra tipos de conta, aprova supervisor e ativa/desativa usuários', async () => {
    const acessoNegado = await requisitar('/professor/usuarios', { user: 101 });
    assert.equal(acessoNegado.status, 302);

    const painel = await requisitar('/professor/usuarios', { user: 104 });
    assert.equal(painel.status, 200);
    const html = await painel.text();
    assert.match(html, /Adicionar usuário/);
    assert.match(html, /Todos os usuários/);
    assert.doesNotMatch(html, /Solicitações de supervisores externos/);
    assert.match(html, /aria-sort=/);
    assert.match(html, /pagination/);
    const segundaPagina = await requisitar('/professor/usuarios?pagina=2', { user: 104 });
    assert.match(await segundaPagina.text(), /Supervisor Externo/);
    const cadastro = await requisitar('/professor/usuarios/novo', { user: 104 });
    assert.equal(cadastro.status, 200);
    const cadastroHtml = await cadastro.text();
    assert.match(cadastroHtml, /data-usuario-form/);
    for (const curso of require('../src/config/cursos').CURSOS) assert.ok(cadastroHtml.includes(curso));

    const paginaFiltrada = await requisitar('/professor/usuarios?tipo=aluno&situacao=ativo&ordenar=nome&dir=desc', { user: 104 });
    assert.equal(paginaFiltrada.status, 200);
    const paginaFiltradaHtml = await paginaFiltrada.text();
    assert.match(paginaFiltradaHtml, /Todos os usuários/);
    const totalFiltrado = await consultar(`SELECT COUNT(*)::int AS total FROM usuarios u
        LEFT JOIN professores p ON p.usuario_id=u.id WHERE u.tipo='aluno' AND u.ativo=true`);
    assert.match(paginaFiltradaHtml, new RegExp(`de ${totalFiltrado.rows[0].total} usuários`));

    for (const [tipo, suffix, extra] of [
        ['aluno', 'estudante', { matricula: '2025000123', curso: 'Curso Técnico em Informática Integrado ao Ensino Médio' }],
        ['professor', 'professor', {}],
        ['supervisor', 'supervisor', { empresa: 'Empresa Nova', funcao: 'Gestor de Estágio' }],
    ]) {
        const resposta = await requisitar('/professor/usuarios', {
            user: 104, method: 'POST',
            body: { nome: `Conta ${suffix}`, email: `${suffix}.novo@example.test`, tipo, ...extra },
        });
        assert.equal(resposta.status, 302);
        const conta = await consultar(`SELECT u.id,u.tipo,u.ativo,p.cargo,p.aprovado,p.empresa_externa,p.funcao_externa,a.matricula,a.curso
            FROM usuarios u LEFT JOIN professores p ON p.usuario_id=u.id
            LEFT JOIN alunos a ON a.usuario_id=u.id WHERE u.email=$1`, [`${suffix}.novo@example.test`]);
        assert.equal(conta.rows.length, 1);
        assert.equal(conta.rows[0].ativo, true);
        if (tipo === 'aluno') {
            assert.equal(conta.rows[0].matricula, '2025000123');
            assert.equal(conta.rows[0].curso, extra.curso);
        }
        if (tipo === 'professor') assert.equal(conta.rows[0].cargo, 'comum');
        if (tipo === 'supervisor') {
            assert.equal(conta.rows[0].cargo, 'supervisor');
            // cadastrado pela gestão, o supervisor externo já nasce liberado
            assert.equal(conta.rows[0].aprovado, true);
            assert.equal(conta.rows[0].empresa_externa, 'Empresa Nova');
            assert.equal(conta.rows[0].funcao_externa, 'Gestor de Estágio');
        }
    }

    const cursoInvalido = await requisitar('/professor/usuarios', {
        user: 104, method: 'POST',
        body: { nome: 'Curso inválido', email: 'curso.invalido@example.test', tipo: 'aluno', curso: 'Outro curso' },
    });
    assert.equal(cursoInvalido.status, 302);
    assert.equal((await consultar("SELECT id FROM usuarios WHERE email='curso.invalido@example.test'")).rows.length, 0);
    const cursoAusente = await requisitar('/professor/usuarios', {
        user: 104, method: 'POST',
        body: { nome: 'Curso ausente', email: 'curso.ausente@example.test', tipo: 'aluno' },
    });
    assert.equal(cursoAusente.status, 302);
    assert.equal((await consultar("SELECT id FROM usuarios WHERE email='curso.ausente@example.test'")).rows.length, 0);

    const emailDuplicado = await requisitar('/professor/usuarios', {
        user: 104, method: 'POST',
        body: { nome: 'Duplicado', email: 'ALUNO1@EXAMPLE.TEST', tipo: 'aluno' },
    });
    assert.equal(emailDuplicado.status, 302);
    assert.equal(emailDuplicado.headers.get('location'), '/professor/usuarios/novo');
    assert.equal((await consultar(`SELECT COUNT(*)::int AS total FROM usuarios
        WHERE LOWER(email)=LOWER('aluno1@example.test')`)).rows[0].total, 1);

    const desativar = await requisitar('/professor/usuarios/2/ativo', {
        user: 104, method: 'POST', body: { ativo: 'false' },
    });
    assert.equal(desativar.status, 302);
    const contaDesativada = await consultar('SELECT ativo FROM usuarios WHERE id=2');
    assert.equal(contaDesativada.rows[0].ativo, false);
    const sessaoExistente = await requisitar('/aluno/dashboard', { user: 2, tipo: 'aluno' });
    assert.equal(sessaoExistente.status, 403);

    const estadoInvalido = await requisitar('/professor/usuarios/3/ativo', {
        user: 104, method: 'POST', body: { ativo: 'valor-invalido' },
    });
    assert.equal(estadoInvalido.status, 302);
    assert.equal((await consultar('SELECT ativo FROM usuarios WHERE id=3')).rows[0].ativo, true);

    const propriaConta = await requisitar('/professor/usuarios/104/ativo', {
        user: 104, method: 'POST', body: { ativo: 'false' },
    });
    assert.equal(propriaConta.status, 302);
    assert.equal((await consultar('SELECT ativo FROM usuarios WHERE id=104')).rows[0].ativo, true);
});
test('admin exclui contas sem vínculos e preserva as que têm dados associados', async () => {
    await db.exec(`INSERT INTO alunos (usuario_id) VALUES (11);
        INSERT INTO atividades (aluno_id,data,horas,descricao) VALUES (1,'2026-11-08',1,'Registro associado');
        UPDATE alunos SET supervisor_id=105 WHERE usuario_id=2;`);

    const alunoVinculado = await requisitar('/professor/usuarios/1/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(alunoVinculado.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=1')).rows.length, 1);
    assert.equal((await consultar('SELECT aluno_id FROM atividades WHERE aluno_id=1')).rows.length, 1);

    const supervisorVinculado = await requisitar('/professor/usuarios/105/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(supervisorVinculado.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=105')).rows.length, 1);

    const propriaConta = await requisitar('/professor/usuarios/104/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(propriaConta.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=104')).rows.length, 1);

    const alunoSemVinculos = await requisitar('/professor/usuarios/11/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(alunoSemVinculos.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=11')).rows.length, 0);
    assert.equal((await consultar('SELECT usuario_id FROM alunos WHERE usuario_id=11')).rows.length, 0);
});
test('exclusão de aluno arquivado é da gestão e bloqueada se houver registros', async () => {
    await db.exec(`UPDATE alunos SET arquivado=true WHERE usuario_id=1;
        INSERT INTO atividades (aluno_id,data,horas,descricao) VALUES (1,'2026-11-08',1,'Registro associado');`);

    const comoProfessor = await requisitar('/professor/aluno/1/excluir', {
        user: 101, method: 'POST',
    });
    assert.equal(comoProfessor.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=1')).rows.length, 1);
    assert.equal((await consultar('SELECT id FROM atividades WHERE aluno_id=1')).rows.length, 1);

    const comoAdmin = await requisitar('/professor/aluno/1/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(comoAdmin.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=1')).rows.length, 1);
    assert.equal((await consultar('SELECT id FROM atividades WHERE aluno_id=1')).rows.length, 1);

    // sem atividades, mas com estágio definido (orientador, supervisor, empresa): ainda é vínculo
    await db.exec('DELETE FROM atividades WHERE aluno_id=1');
    await requisitar('/professor/aluno/1/excluir', { user: 104, method: 'POST' });
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=1')).rows.length, 1);

    // cadastro que nunca teve estágio definido pode ser excluído
    await db.exec("UPDATE alunos SET status='lista_espera', orientador_id=NULL, supervisor_id=NULL, empresa=NULL WHERE usuario_id=1");
    const semRegistro = await requisitar('/professor/aluno/1/excluir', {
        user: 104, method: 'POST',
    });
    assert.equal(semRegistro.status, 302);
    assert.equal((await consultar('SELECT id FROM usuarios WHERE id=1')).rows.length, 0);
});
