// Tela "Indicadores": separada do Acompanhamento, uma aba por vez, para o
// administrador e o setor de estágios, com exportação de cada tabela.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS, CURSO } = require('./helpers/ambiente');
const indicadores = require('../src/models/indicadores');

let amb;
const { admin, servidora, orientadora, supervisor, ana, bruno, carla, davi } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const pagina = async (consulta = '', como = servidora) => (await amb.pedir(`/professor/indicadores${consulta}`, { como })).text();

test('só administrador e setor de estágios abrem os indicadores; cada aba carrega a sua parte', async () => {
    for (const quem of [admin, servidora]) assert.equal((await amb.pedir('/professor/indicadores', { como: quem })).status, 200);
    for (const quem of [orientadora, supervisor]) assert.equal((await amb.pedir('/professor/indicadores', { como: quem })).status, 302);
    assert.equal((await amb.pedir('/professor/indicadores/exportar.csv?tabela=funil', { como: orientadora })).status, 302);

    const hoje = await pagina();
    assert.match(hoje, /Cadastros aguardando aprovação/);
    assert.doesNotMatch(hoje, /Funil do estágio/);
    for (const [aba, texto] of [['fluxo', /Funil do estágio/], ['ritmo', /Projeção de término/], ['supervisao', /Fila de validação/],
        ['empresas', /Empresas concedentes/], ['resultados', /Notas por curso/]]) {
        const html = await pagina(`?aba=${aba}`);
        assert.match(html, texto, aba);
        assert.match(html, new RegExp(`href="/professor/indicadores\\?aba=${aba}" class="dashboard-tab is-active"`));
    }
    // fora da barra de navegação: chega-se pelo Acompanhamento e pela Administração
    assert.doesNotMatch(hoje, /href="\/professor\/indicadores" class="nav-link/);
    assert.match(await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text(), /href="\/professor\/indicadores"/);
    for (const quem of [admin, servidora]) {
        assert.match(await (await amb.pedir('/professor/administracao', { como: quem })).text(), /href="\/professor\/indicadores" class="action-card"/);
    }
});

test('hoje: cadastros, prazos de banca vencidos e validações atrasadas', async () => {
    await amb.sql("UPDATE alunos SET horas_cumpridas_em = NOW() - INTERVAL '70 days' WHERE usuario_id = $1", [bruno]);
    await amb.sql(`INSERT INTO atividades (aluno_id, data, horas, descricao, status_validacao, criado_em)
        VALUES ($1, '2026-10-01', 2, 'Antiga', 'pendente', NOW() - INTERVAL '10 days')`, [ana]);
    const d = await indicadores.carregar('hoje', { curso: '', periodo: '' });
    assert.deepEqual(d.cadastros.map((a) => a.usuario_id), [carla]);
    assert.deepEqual(d.prazosVencidos.map((a) => a.usuario_id), [bruno]);
    assert.deepEqual(d.supervisoresAtrasados.map((s) => s.id), [supervisor]);
    assert.match(await pagina(), /vencido há 10 dias/);
});

test('fluxo: funil acumulado e tempo médio de cada etapa', async () => {
    await amb.sql("INSERT INTO atividades (aluno_id, data, horas, descricao, status_validacao) VALUES ($1, '2026-09-01', 4, 'Início', 'validada')", [davi]);
    await amb.sql("UPDATE alunos SET horas_cumpridas_em = '2026-10-01 12:00-03' WHERE usuario_id = $1", [davi]);
    // Bruno (semente) começou em 05/10 e cumpriu as horas em 15/10: 10 dias
    await amb.sql("UPDATE alunos SET horas_cumpridas_em = '2026-10-15 12:00-03' WHERE usuario_id = $1", [bruno]);
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala, situacao, atualizado_por)
        VALUES ($1, $2, $3, $4, '2026-10-21', '09:00', '10:00', 'Sala 1', 'realizada', $2)`, [davi, orientadora, supervisor, PESSOAS.outroProfessor]);
    const d = await indicadores.carregar('fluxo', { curso: CURSO, periodo: '' });
    const n = Object.fromEntries(d.funilGeral.map((e) => [e.chave, e.n]));
    assert.ok(n.cadastro >= n.andamento && n.andamento >= n.horas && n.horas >= n.encerrado);
    assert.equal(n.encerrado, 1);
    const [inicioHoras, horasBanca] = d.tempos[0].etapas;
    assert.equal(inicioHoras.n, 2);
    assert.equal(inicioHoras.dias, 20); // média de 30 (Davi: 01/09 → 01/10) e 10 (Bruno)
    assert.equal(horasBanca.n, 1);
    assert.equal(horasBanca.dias, 20); // Davi: 01/10 → 21/10
});

test('ritmo: projeção pelo ritmo das últimas 4 semanas e mapa de calor', async () => {
    const recente = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    await amb.sql("INSERT INTO atividades (aluno_id, data, horas, descricao, status_validacao) VALUES ($1, $2, 8, 'Recente', 'validada')", [ana, recente]);
    const d = await indicadores.carregar('ritmo', { curso: '', periodo: '' });
    const daAna = d.projecao.find((a) => a.usuario_id === ana);
    assert.equal(daAna.ritmo, 2); // 8 h em 4 semanas
    assert.ok(daAna.previsao > d.hoje);
    assert.ok(d.mapa.semanas.flat().some((dia) => dia.data === recente && dia.horas === 8));
});

test('empresas com desligamento e motivo; resultados com notas, autoavaliação e concluintes', async () => {
    await amb.pedir(`/professor/aluno/${ana}/desligar`, { como: supervisor, corpo: { motivo: 'Empresa fechou o setor' } });
    const empresas = await indicadores.carregar('empresas', { curso: '', periodo: '' });
    assert.equal(empresas.desligamentos[0].motivo, 'Empresa fechou o setor');
    assert.ok(empresas.ranking.find((e) => e.nome === 'Agro Vale').desligamentos >= 1);
    assert.match(await pagina('?aba=empresas'), /Empresa fechou o setor/);

    await amb.sql(`INSERT INTO fares (aluno_id, nota_fac, banca, resultado) VALUES ($1, 8, '[[8,8,8],[7,7,7],[9,9,9]]', 'aprovado')`, [davi]);
    await amb.sql(`INSERT INTO faas (aluno_id, empresa, periodo, notas, atividades, respostas, data_assinatura)
        VALUES ($1, 'Agro Vale', 'out', '[9,9,9,9,9,9,9,9,9,9]', 'x', '["sim","sim","nao","sim","mais_menos","sim","sim"]', '2026-10-20')`, [davi]);
    const r = await indicadores.carregar('resultados', { curso: CURSO, periodo: '' });
    assert.equal(r.porCurso[0].encerrados, 1);
    assert.equal(r.porCurso[0].resultados.find((x) => x.chave === 'aprovado').n, 1);
    assert.equal(r.faa[0].perguntas[2].nao, 1);
    assert.equal(r.concluintes.length, 1);
});

test('exportação: cada tabela vira planilha com os filtros; tabela desconhecida é recusada', async () => {
    const resposta = await amb.pedir(`/professor/indicadores/exportar.csv?tabela=hoje-cadastros&curso=${encodeURIComponent(CURSO)}`, { como: servidora });
    assert.equal(resposta.status, 200);
    assert.match(resposta.headers.get('content-type'), /text\/csv/);
    assert.match(resposta.headers.get('content-disposition'), /indicadores-hoje-cadastros-Informatica\.csv/);
    const bytes = Buffer.from(await resposta.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]); // BOM, para o Excel abrir com acentos
    const csv = bytes.toString('utf8');
    assert.match(csv, /"Estudante";"Curso";"Cadastro"/);
    assert.match(csv, /"Carla Costa"/);
    for (const tabela of Object.keys(indicadores.TABELAS)) {
        assert.equal((await amb.pedir(`/professor/indicadores/exportar.csv?tabela=${tabela}&periodo=2026`, { como: admin })).status, 200, tabela);
    }
    assert.equal((await amb.pedir('/professor/indicadores/exportar.csv?tabela=__proto__', { como: admin })).status, 404);
});

test('período: ano e semestres viram intervalos de datas', () => {
    assert.deepEqual(indicadores.intervaloDoPeriodo('2026'), { inicio: '2026-01-01', fim: '2027-01-01' });
    assert.deepEqual(indicadores.intervaloDoPeriodo('2026.1'), { inicio: '2026-01-01', fim: '2026-07-01' });
    assert.deepEqual(indicadores.intervaloDoPeriodo('2026.2'), { inicio: '2026-07-01', fim: '2027-01-01' });
    assert.deepEqual(indicadores.intervaloDoPeriodo('x'), { inicio: null, fim: null });
    assert.equal(indicadores.fimDoPeriodoLetivo('2026-03-10'), '2026-06-30');
    assert.equal(indicadores.fimDoPeriodoLetivo('2026-12-25'), '2027-06-30');
});
