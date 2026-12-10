// Painel "Estagiários" do professor: pendências (o que só ele pode fazer agora),
// o que está com outras pessoas, indicadores e a etapa atual de cada estudante.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { montarPainel, diasDesde } = require('../src/utils/pendenciasProfessor');

let amb;
const { orientadora, supervisor, outroProfessor, ana, bruno, davi } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const painel = async (como, consulta = '') => (await amb.pedir(`/professor/dashboard${consulta}`, { como })).text();
// a seção de pendências, sem o resto da tela
const pendencias = (html) => (html.match(/<section class="card painel-pendencias"[\s\S]*?<\/section>/) || [''])[0];
const indicador = (html, rotulo) => Number((html.match(new RegExp(`${rotulo}</span>\\s*<strong class="painel-indicador-numero">(\\d+)`)) || [])[1]);
const relatorio = (alunoId, situacao, dias = 3) => amb.sql(
    `INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, enviado_em, avaliado_em)
     SELECT usuario_id, versao_estagio, 'escrito', $2::varchar, NOW() - make_interval(days => $3::int), CASE WHEN $2::varchar = 'aprovado' THEN NOW() - make_interval(days => $3::int) END
     FROM alunos WHERE usuario_id = $1`, [alunoId, situacao, dias]);

test('o orientador vê o que espera por ele e o que está com outras pessoas', async () => {
    const html = await painel(orientadora);
    const secao = pendencias(html);
    // Bruno cumpriu as horas: falta a FAPO; Davi teve a ata concluída: falta o SIPAC
    assert.match(secao, /Preencher a FAPO<\/strong>\s*<span>Bruno Brito/);
    assert.match(secao, new RegExp(`href="/professor/aluno/${bruno}/fapo"`));
    assert.match(secao, /Enviar a ata assinada pelo SIPAC<\/strong>\s*<span>Davi Dias/);
    // FAC é do supervisor externo, FAA e relatório são do estudante
    assert.match(secao, /FAC com o supervisor \(1\)/);
    assert.match(secao, /FAA com o estudante \(1\)/);
    assert.match(secao, /Relatório com o estudante \(1\)/);
    // arquivados (Eva) não entram
    assert.doesNotMatch(secao, /Eva Esteves/);
    assert.equal(indicador(html, 'Precisam de você'), 2);
    assert.equal(indicador(html, 'Cumprindo horas'), 1);
    assert.equal(indicador(html, 'Horas cumpridas'), 2);

    // outro professor não vê nada disso
    assert.match(pendencias(await painel(outroProfessor)), /Nada esperando por você agora/);
});

test('o relatório enviado vira pendência; aprovado, a próxima é agendar a banca', async () => {
    await relatorio(bruno, 'enviado');
    let secao = pendencias(await painel(orientadora));
    assert.match(secao, /há 3 dias<\/span>\s*<span class="pendencia-texto">\s*<strong>Avaliar o relatório<\/strong>\s*<span>Bruno Brito/);
    assert.doesNotMatch(secao, /Relatório com o estudante/);

    await amb.sql("UPDATE relatorios SET situacao = 'aprovado', avaliado_em = NOW() WHERE aluno_id = $1", [bruno]);
    secao = pendencias(await painel(orientadora));
    assert.doesNotMatch(secao, /Avaliar o relatório/);
    assert.match(secao, /Agendar a banca<\/strong>\s*<span>Bruno Brito/);

    // com a banca marcada no futuro, sai a pendência; no dia, a próxima é a ata
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala)
        VALUES ($1, $2, $3, $4, CURRENT_DATE + 5, '14:00', '15:00', 'Sala 1')`, [bruno, orientadora, supervisor, outroProfessor]);
    secao = pendencias(await painel(orientadora));
    assert.doesNotMatch(secao, /Agendar a banca|ata da banca/);
    await amb.sql('UPDATE bancas SET data = CURRENT_DATE WHERE aluno_id = $1', [bruno]);
    assert.match(pendencias(await painel(orientadora)), /Preencher a ata da banca<\/strong>\s*<span>Bruno Brito/);
});

test('o supervisor do IFC vê as horas para validar', async () => {
    await amb.sql(`INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, status_validacao)
        VALUES ($1, CURRENT_DATE, '08:00', '10:00', 2, 'Poda', 'pendente')`, [ana]);
    const secao = pendencias(await painel(supervisor));
    assert.match(secao, /Validar 2h de atividades<\/strong>\s*<span>Ana Andrade/);
    assert.match(secao, new RegExp(`href="/professor/aluno/${ana}\\?aba=atividades"`));
    // a orientadora não valida: para ela, as horas estão com o supervisor
    const daOrientadora = pendencias(await painel(orientadora));
    assert.doesNotMatch(daOrientadora, /Validar/);
    assert.match(daOrientadora, /Horas aguardando validação do supervisor \(1\)/);
});

test('quem está há mais de 15 dias sem registrar aparece no indicador e no recorte', async () => {
    let html = await painel(orientadora);
    assert.equal(indicador(html, 'Sem registrar há \\+15 dias'), 0);
    assert.match(html, /Registrou hoje/);

    await amb.sql("UPDATE alunos SET relatorio_atualizado_em = NOW() - INTERVAL '20 days' WHERE usuario_id = $1", [ana]);
    html = await painel(orientadora);
    assert.equal(indicador(html, 'Sem registrar há \\+15 dias'), 1);
    assert.match(html, /ultimo-registro is-parado">Último registro há 20 dias/);

    const recorte = await painel(orientadora, '?f=1&parados=1');
    assert.match(recorte, /Mostrando quem está há mais de 15 dias sem registrar atividades/);
    assert.match(recorte, /Ana Andrade/);
    assert.doesNotMatch(recorte.replace(pendencias(recorte), ''), /Bruno Brito/);
    // a busca mantém o recorte
    assert.match(recorte, /<input type="hidden" name="parados" value="1">/);
});

test('a lista mostra a etapa atual e destaca quando ela é do professor', async () => {
    const html = await painel(orientadora, '?f=1&status=em_andamento&status=aguardando_banca&status=encerrado');
    assert.match(html, /<th>Etapa atual<\/th>/);
    // Bruno: a FAPO é da orientadora
    assert.match(html, new RegExp(`<a href="/professor/aluno/${bruno}/fapo" class="etapa-minha"><strong>Você:</strong> preencher a FAPO`));
    // Ana: cumprindo horas, com estudante e supervisor
    assert.match(html, /Horas de estágio · estudante e supervisor/);
    assert.match(html, /aria-label="1 de 9 etapas concluídas"/);
});

test('as pendências mais antigas vêm primeiro e mudam de cor com o tempo', () => {
    const hoje = new Date(2026, 11, 10, 12);
    const dia = (n) => new Date(2026, 11, 10 - n, 9);
    const base = {
        status: 'concluido', orientador_id: 1, supervisor_id: 2, carga_horaria: 10, horas_realizadas: 10,
        horas_pendentes: 0, tem_fac: true, tem_faa: true, tem_fapo: true, tem_fare: false,
    };
    const { minhas, contagem, porAluno } = montarPainel({
        professorId: 1,
        hoje,
        estudantes: [
            { ...base, usuario_id: 1, nome: 'Recente', relatorio_situacao: 'enviado', relatorio_enviado_em: dia(2) },
            { ...base, usuario_id: 2, nome: 'Antigo', relatorio_situacao: 'enviado', relatorio_enviado_em: dia(20) },
            { ...base, usuario_id: 3, nome: 'Médio', tem_fapo: false, horas_cumpridas_em: dia(8) },
            { ...base, usuario_id: 4, nome: 'Encerrado', encerrado_em: dia(1), ata_sipac_em: dia(1) },
        ],
        solicitacoes: [{ id: 9, aluno_id: 5, estagiario: 'Nova', enviado_em: dia(0) }],
    });
    assert.deepEqual(minhas.map((p) => [p.nome, p.rotuloDias, p.urgencia]), [
        ['Antigo', 'há 20 dias', 'atraso'],
        ['Médio', 'há 8 dias', 'atencao'],
        ['Recente', 'há 2 dias', 'normal'],
        ['Nova', 'hoje', 'normal'],
    ]);
    assert.equal(contagem.pendencias, 4);
    // encerrado sem relatório pelo sistema: nada mais é etapa atual
    assert.equal(porAluno.get(4).atual, null);
    assert.equal(diasDesde(null, hoje), null);
});

test('o supervisor externo vê as próprias pendências, os indicadores e a mesma tabela do orientador', async () => {
    const { externo } = PESSOAS;
    let html = await painel(externo);
    // Bruno cumpriu as horas: a FAC é do supervisor externo
    assert.match(pendencias(html), /Preencher a FAC<\/strong>\s*<span>Bruno Brito/);
    assert.doesNotMatch(pendencias(html), /Com outras pessoas|FAPO|SIPAC/);
    assert.equal(indicador(html, 'Precisam de você'), 1);
    assert.equal(indicador(html, 'Concluídos'), 1);
    assert.match(html, /Horas a validar<\/span>\s*<strong class="painel-indicador-numero">0h/);
    assert.doesNotMatch(html, /Sem registrar há/);
    assert.match(html, new RegExp(`<a href="/professor/aluno/${bruno}/fac" class="etapa-minha"><strong>Você:</strong> preencher a FAC`));
    // o destaque antigo de FAC deu lugar às pendências
    assert.doesNotMatch(html, /fac-destaque/);

    await amb.sql(`INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, status_validacao)
        VALUES ($1, CURRENT_DATE, '08:00', '09:30', 1.5, 'Colheita', 'pendente')`, [bruno]);
    html = await painel(externo);
    assert.match(html, /Horas a validar<\/span>\s*<strong class="painel-indicador-numero">1,5h/);
    assert.match(pendencias(html), /Validar 1,5h de atividades<\/strong>\s*<span>Bruno Brito/);

    // em andamento e sem nada a validar: a etapa é do estudante, com o último registro
    await amb.sql("DELETE FROM atividades WHERE aluno_id = $1 AND status_validacao = 'pendente'", [bruno]);
    await amb.sql("UPDATE alunos SET status = 'em_andamento', relatorio_atualizado_em = NOW() - INTERVAL '4 days' WHERE usuario_id = $1", [bruno]);
    html = await painel(externo);
    assert.match(pendencias(html), /Nada esperando por você agora/);
    assert.match(html, /Horas de estágio · estudante e supervisor/);
    assert.match(html, /Último registro há 4 dias/);
    // na tabela, sem papel e com a situação no vocabulário do supervisor externo
    assert.doesNotMatch(html, /<th>Papel<\/th>/);
    assert.match(html, />Em andamento<\/span>/);
    assert.match(html, /aria-label="1 de 4 etapas concluídas"/);
    assert.equal(indicador(html, 'Em andamento'), 1);
});
