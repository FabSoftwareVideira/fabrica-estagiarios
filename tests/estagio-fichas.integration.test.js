// FAC, FAA, FAPO e ata: rascunhos, permissões e PDF.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const facs = require('../src/models/facs');
const fichasRascunhos = require('../src/models/fichasRascunhos');
const { mediaFac } = require('../src/utils/fac');
const { gerarFacPdf } = require('../src/services/facPdf');
const { prepararEstagio, db, requisitar, consultar, form } = require('./helpers/estagio');

prepararEstagio();

test('FAC: supervisor preenche, persiste notas e média; aluno e orientador consultam PDF', async () => {
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    assert.equal((await requisitar('/professor/aluno/1/fac', { method: 'POST', body: form() })).status, 302);
    const fac = await facs.buscarPorAluno(1);
    assert.equal(fac.nota, 8.5); assert.equal(fac.supervisor_nome, 'Supervisor Teste');
    assert.equal(fac.curso, 'Curso Técnico de Agropecuária Integrado ao Ensino Médio');
    const tela = await requisitar('/professor/aluno/1/fac'); assert.equal(tela.status, 200);
    assert.match(await tela.text(), /Média 8,5/);
    for (const [rota, user] of [['/professor/aluno/1/fac/pdf', 102], ['/aluno/fac/pdf', 1]]) {
        const pdf = await requisitar(rota, { user });
        assert.equal(pdf.status, 200); assert.match(pdf.headers.get('content-type'), /application\/pdf/);
        assert.equal((await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(), 2);
    }
    for (const [rota, user] of [['/professor/fichas', 101], ['/professor/aluno/1', 101], ['/aluno/dashboard?aba=fichas', 1], ['/professor/aluno/1/fare', 102]]) {
        const r = await requisitar(rota, { user }); assert.equal(r.status, 200, rota);
        assert.match(await r.text(), /FAC/);
    }
});
test('FAA permite salvar rascunho parcial e continuar após nova requisição', async () => {
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    const salvamento = await requisitar('/aluno/faa', {
        user: 1, method: 'POST',
        body: { acao: 'rascunho', periodo: '01/09/2026 a 30/09/2026', atividades: 'Atendimento e organização', nota_1: '8.5' },
    });
    assert.equal(salvamento.status, 302);
    assert.equal(await consultar('SELECT aluno_id FROM faas WHERE aluno_id=1').then((r) => r.rows.length), 0);
    const rascunho = await fichasRascunhos.buscar(1, 'FAA');
    assert.equal(rascunho.dados.periodo, '01/09/2026 a 30/09/2026');
    assert.equal(rascunho.dados.notas[0], '8.5');
    const tela = await requisitar('/aluno/faa', { user: 1 });
    const html = await tela.text();
    assert.equal(tela.status, 200);
    assert.match(html, /value="01\/09\/2026 a 30\/09\/2026"/);
    assert.match(html, /name="nota_1"[^>]*value="8,5"/);
    assert.match(html, /Salvar rascunho/);
    const finalizacao = await requisitar('/aluno/faa', {
        user: 1, method: 'POST',
        body: {
            acao: 'salvar',
            periodo: '01/09/2026 a 30/09/2026',
            atividades: 'Atendimento e organização',
            data_assinatura: '2026-09-30',
            comentarios: '',
            ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`nota_${i + 1}`, '8'])),
            ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`q_${i + 1}`, 'sim'])),
        },
    });
    assert.equal(finalizacao.status, 302);
    assert.equal(await fichasRascunhos.buscar(1, 'FAA'), null);
});
test('FAPO e FAC permitem salvar e retomar rascunhos parciais', async () => {
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    const fapoPost = await requisitar('/professor/aluno/1/fapo', {
        user: 102, method: 'POST',
        body: { acao: 'rascunho', comentarios: 'Acompanhamento em andamento' },
    });
    assert.equal(fapoPost.status, 302);
    assert.equal((await fichasRascunhos.buscar(1, 'FAPO')).dados.comentarios, 'Acompanhamento em andamento');
    const fapoTela = await requisitar('/professor/aluno/1/fapo', { user: 102 });
    assert.equal(fapoTela.status, 200);
    assert.match(await fapoTela.text(), /Acompanhamento em andamento/);
    const fapoFinal = await requisitar('/professor/aluno/1/fapo', {
        user: 102, method: 'POST',
        body: { acao: 'salvar', nota: '8.5', comentarios: 'Avaliação completa', data_assinatura: '2026-09-30' },
    });
    assert.equal(fapoFinal.status, 302);
    assert.equal(await fichasRascunhos.buscar(1, 'FAPO'), null);

    const facPost = await requisitar('/professor/aluno/1/fac', {
        user: 101, method: 'POST',
        body: { acao: 'rascunho', periodo: '01/09/2026 a 30/09/2026', nota_0: '7.5' },
    });
    assert.equal(facPost.status, 302);
    assert.equal(await consultar('SELECT aluno_id FROM facs WHERE aluno_id=1').then((r) => r.rows.length), 0);
    assert.equal((await fichasRascunhos.buscar(1, 'FAC')).dados.notas[0], '7.5');
    const facTela = await requisitar('/professor/aluno/1/fac', { user: 101 });
    assert.equal(facTela.status, 200);
    const facTelaHtml = await facTela.text();
    assert.match(facTelaHtml, /value="7,5"/);
    assert.match(facTelaHtml, /id="empresa"[^>]*maxlength="60"/);
    assert.match(facTelaHtml, /id="periodo"[^>]*maxlength="35"/);
    assert.match(facTelaHtml, /id="nota_0"[^>]*data-nota-casas="2"/);
    assert.match(facTelaHtml, /id="atividades"[^>]*rows="2"/);
    assert.match(facTelaHtml, /id="atividades"[^>]*maxlength="300"/);
    assert.match(facTelaHtml, /id="comentarios"[^>]*rows="2"/);
    assert.match(facTelaHtml, /id="comentarios"[^>]*maxlength="300"/);
    assert.match(facTelaHtml, /placeholder="0,00"/);
    const facFinal = await requisitar('/professor/aluno/1/fac', {
        user: 101, method: 'POST', body: form(),
    });
    assert.equal(facFinal.status, 302);
    assert.equal(await fichasRascunhos.buscar(1, 'FAC'), null);
});
test('rascunho da ata já é salvo no banco e pode ser continuado', async () => {
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    const salvamento = await requisitar('/professor/aluno/1/fare', {
        user: 102, method: 'POST',
        body: { acao: 'salvar', periodo: '01/09/2026 a 30/09/2026', comentarios: 'Revisar banca', banca_1_1: '8' },
    });
    assert.equal(salvamento.status, 302);
    const fare = (await consultar('SELECT periodo, comentarios, banca FROM fares WHERE aluno_id=1')).rows[0];
    assert.equal(fare.periodo, '01/09/2026 a 30/09/2026');
    assert.equal(fare.comentarios, 'Revisar banca');
    assert.equal(fare.banca[0][0], 8);
    assert.equal((await consultar('SELECT encerrado_em FROM alunos WHERE usuario_id=1')).rows[0].encerrado_em, null);
});
test('FAC: permissões, encerramento, arquivamento e dados inválidos bloqueiam alterações', async () => {
    assert.equal((await requisitar('/professor/aluno/1/fac', { method: 'POST', body: form() })).status, 403);
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    for (const user of [102, 103]) assert.equal((await requisitar('/professor/aluno/1/fac', { user, method: 'POST', body: form() })).status, 403);
    assert.equal((await requisitar('/professor/aluno/1/fac/pdf', { user: 103 })).status, 403);
    for (const alteracao of [{ nota_0: '' }, { nota_1: '11' }, { nota_2: '-1' }, { nota_3: 'NaN' }, { nota_4: '1.555' }, { atividades: '' }, { atividades: 'A'.repeat(301) }, { comentarios: 'C'.repeat(301) }, { empresa: 'E'.repeat(61) }, { periodo: 'P'.repeat(36) }]) {
        assert.equal((await requisitar('/professor/aluno/1/fac', { method: 'POST', body: { ...form(), ...alteracao } })).status, 422);
    }
    assert.equal(await facs.buscarPorAluno(1), null);
    await db.exec('UPDATE alunos SET encerrado_em=NOW() WHERE usuario_id=1');
    const facEncerrada = await requisitar('/professor/aluno/1/fac', { user: 101 });
    assert.equal(facEncerrada.status, 200);
    assert.match(await facEncerrada.text(), /A ata da banca já foi emitida/);
    assert.equal((await requisitar('/professor/aluno/1/fac', { user: 101, method: 'POST', body: form() })).status, 403);
    // nem rascunho pode ser salvo depois da ata emitida
    assert.equal((await requisitar('/professor/aluno/1/fac', { user: 101, method: 'POST', body: { ...form(), acao: 'rascunho' } })).status, 403);
    await db.exec('UPDATE alunos SET encerrado_em=NULL, arquivado=true WHERE usuario_id=1');
    assert.equal((await requisitar('/professor/aluno/1/fac', { method: 'POST', body: form() })).status, 403);

    // notas aceitam até duas casas decimais
    await db.exec('UPDATE alunos SET arquivado=false WHERE usuario_id=1');
    assert.equal((await requisitar('/professor/aluno/1/fac', { method: 'POST', body: { ...form(), nota_0: '7.55' } })).status, 302);
    assert.equal((await facs.buscarPorAluno(1)).notas[0], 7.55);
});
test('ata usa média da FAC salva e ignora nota forjada no formulário', async () => {
    await db.exec(`UPDATE alunos SET status='concluido' WHERE usuario_id=1;`);
    await requisitar('/professor/aluno/1/fac', { method: 'POST', body: form() });
    const r = await requisitar('/professor/aluno/1/fare', { user: 102, method: 'POST', body: { acao: 'salvar', nota_fac: '10' } });
    assert.equal(r.status, 302);
    assert.equal(Number((await consultar('SELECT nota_fac FROM fares WHERE aluno_id=1')).rows[0].nota_fac), 8.5);
});
test('PDF preserva textos longos em anexo e média aceita zero', async () => {
    assert.equal(mediaFac(Array(10).fill(0)), 0);
    assert.equal(mediaFac([...Array(5).fill(8.4), ...Array(5).fill(8.5)]), 8.5);
    const bytes = await gerarFacPdf({ aluno: { nome: 'Estudante Teste', orientador_nome: 'Orientador Teste' }, fac: {
        ...form(), notas: Array(10).fill(10), atividades: 'Atividade detalhada. '.repeat(70), comentarios: 'Comentário extenso. '.repeat(70), supervisor_nome: 'Supervisor Teste',
    } });
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 4);
});
