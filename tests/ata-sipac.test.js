// Ata da banca no SIPAC: depois que o orientador conclui a ata no sistema, ele a
// publica no SIPAC (fora do sistema) com a banca como assinante e informa o número
// do documento. O setor de estágios registra o recebimento, e isso conclui o processo.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { estagioStatus } = require('../src/config/status');

let amb;
const { admin, servidora, orientadora, supervisor, davi, bruno } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const ata = async (id = davi) => (await amb.sql('SELECT ata_sipac_em, ata_sipac_por, ata_sipac_referencia FROM alunos WHERE usuario_id = $1', [id]))[0];

test('com a ata concluída, o estágio aguarda o recebimento pelo SIPAC', async () => {
    assert.equal(estagioStatus({ status: 'concluido', encerrado_em: new Date(), ata_sipac_em: null }).chave, 'aguardando_ata');
    assert.equal(estagioStatus({ status: 'concluido', encerrado_em: new Date(), ata_sipac_em: new Date() }).chave, 'encerrado');
    // consultas que não trazem a coluna continuam vendo o estágio como encerrado
    assert.equal(estagioStatus({ status: 'concluido', encerrado_em: new Date() }).chave, 'encerrado');

    const doOrientador = await (await amb.pedir(`/professor/aluno/${davi}`, { como: orientadora })).text();
    assert.match(doOrientador, /Última etapa: publicar a ata no SIPAC/);
    assert.match(doOrientador, /data-abrir-modal="sipac-passos">[\s\S]*?Ver passo a passo/);
    // passo a passo com o caminho e os campos do SIPAC, prontos para copiar
    assert.match(doOrientador, /href="https:\/\/sig\.ifc\.edu\.br\/sipac\/"/);
    assert.match(doOrientador, /Protocolo<\/strong> › <strong class="sipac-menu">Menu<\/strong> › <strong class="sipac-menu">Documentos<\/strong> › <strong class="sipac-menu">Cadastrar Documento/);
    assert.match(doOrientador, /data-copiar="ATA"/);
    assert.match(doOrientador, /data-copiar="Ata da banca de estágio supervisionado do\(a\) estudante Davi Dias/);
    assert.match(doOrientador, /Dados do Interessado a Ser Inserido[\s\S]*?data-copiar="Davi Dias/);
    assert.match(doOrientador, /data-copiar="11\.01\.07\.01\.03\.03 VIDEIRA - COORD\.EXTENSÃO, ESTAG EGRESSOS \(11\.01\.07\.01\.03\.03\)"/);
    assert.match(doOrientador, /Informar publicação/);
    assert.doesNotMatch(doOrientador, /Marcar como recebida/);

    const doSetor = await (await amb.pedir(`/professor/aluno/${davi}`, { como: servidora })).text();
    assert.match(doSetor, /Falta a publicação da ata no SIPAC/);
    assert.match(doSetor, /Marcar como recebida/);
    // o passo a passo é só do orientador
    assert.doesNotMatch(doSetor, /id="sipac-passos"/);
    assert.match(doSetor, /Aguardando ata no SIPAC/);

    const doEstudante = await (await amb.pedir('/aluno/dashboard', { como: davi })).text();
    assert.match(doEstudante, /Falta o seu orientador publicar a ata no SIPAC/);
});

test('só o setor de estágios marca o recebimento, com o número do documento opcional', async () => {
    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: orientadora, corpo: {} });
    assert.match(amb.flash(orientadora).message, /Apenas o setor de estágios/);
    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: supervisor, corpo: {} });
    assert.equal((await ata()).ata_sipac_em, null);

    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: servidora, corpo: { referencia: ' 23473.001234/2026-11 ' } });
    assert.match(amb.flash(servidora).message, /recebida pelo SIPAC.*concluído/);
    const registro = await ata();
    assert.ok(registro.ata_sipac_em);
    assert.equal(registro.ata_sipac_por, servidora);
    assert.equal(registro.ata_sipac_referencia, '23473.001234/2026-11');

    const tela = await (await amb.pedir(`/professor/aluno/${davi}`, { como: orientadora })).text();
    assert.match(tela, /Processo do estágio concluído/);
    assert.match(tela, /registrado por Sara Servidora/);
    assert.match(tela, /23473\.001234\/2026-11/);
    assert.match(await (await amb.pedir('/aluno/dashboard', { como: davi })).text(), /Estágio concluído/);

    // marcar de novo não muda nada; desfazer volta a aguardar
    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /já estava registrado/);
    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: admin, corpo: { desfazer: '1' } });
    assert.equal((await ata()).ata_sipac_em, null);
});

test('sem a ata concluída não dá para marcar; reabrir o estágio desfaz o recebimento', async () => {
    await amb.pedir(`/professor/aluno/${bruno}/ata-sipac`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /ainda não foi concluída/);
    assert.equal((await ata(bruno)).ata_sipac_em, null);

    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: servidora, corpo: {} });
    assert.ok((await ata()).ata_sipac_em);
    await amb.pedir(`/professor/aluno/${davi}/fare/reabrir`, { como: orientadora, corpo: {} });
    const [aluno] = await amb.sql('SELECT encerrado_em, ata_sipac_em FROM alunos WHERE usuario_id = $1', [davi]);
    assert.equal(aluno.encerrado_em, null);
    assert.equal(aluno.ata_sipac_em, null);
});

test('o acompanhamento separa quem aguarda a ata no SIPAC', async () => {
    const acompanhamento = require('../src/models/acompanhamento');
    let estudantes = await acompanhamento.listarEstudantes();
    let daviLinha = estudantes.find((a) => a.usuario_id === davi);
    assert.equal(daviLinha.etapa, 'aguardando_ata');
    assert.ok(daviLinha.pendencias.includes('O orientador ainda não publicou a ata no SIPAC'));

    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: servidora, corpo: { voltar: 'acompanhamento' } });
    estudantes = await acompanhamento.listarEstudantes();
    daviLinha = estudantes.find((a) => a.usuario_id === davi);
    assert.equal(daviLinha.etapa, 'encerrado');
    assert.deepEqual(daviLinha.pendencias, []);
});

const publicacao = async (id = davi) => (await amb.sql(
    'SELECT ata_publicada_em, ata_publicada_por, ata_publicada_referencia, ata_sipac_referencia FROM alunos WHERE usuario_id = $1', [id]))[0];
const avisosDoSetor = async () => Number((await amb.sql(
    "SELECT COUNT(*) AS n FROM notificacoes WHERE tipo = 'ata_publicada' AND aluno_id = $1 AND usuario_id = $2", [davi, servidora]))[0].n);

test('o orientador informa a publicação no SIPAC e a etapa passa ao setor', async () => {
    // só o orientador, e com o número do documento
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: servidora, corpo: { referencia: '123' } });
    assert.match(amb.flash(servidora).message, /Apenas o orientador/);
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { referencia: '  ' } });
    assert.match(amb.flash(orientadora).message, /Informe o número do documento/);
    assert.equal((await publicacao()).ata_publicada_em, null);
    // sem a ata concluída não há o que publicar
    await amb.pedir(`/professor/aluno/${bruno}/ata-publicada`, { como: orientadora, corpo: { referencia: '123' } });
    assert.match(amb.flash(orientadora).message, /Conclua a ata/);

    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { referencia: ' 23473.000999/2026-01 ' } });
    assert.match(amb.flash(orientadora).message, /setor de estágios vai conferir/);
    let registro = await publicacao();
    assert.ok(registro.ata_publicada_em);
    assert.equal(registro.ata_publicada_por, orientadora);
    assert.equal(registro.ata_publicada_referencia, '23473.000999/2026-01');
    assert.equal(await avisosDoSetor(), 1);

    // o orientador não tem mais a pendência; a etapa fica com o setor
    const painel = await (await amb.pedir('/professor/dashboard', { como: orientadora })).text();
    assert.doesNotMatch(painel, /Publicar a ata no SIPAC<\/strong>/);
    assert.match(painel, /Ata no SIPAC com o setor de estágios \(1\)/);
    const fichas = await (await amb.pedir('/professor/fichas?aba=encerrados', { como: orientadora })).text();
    assert.match(fichas, /aria-label="SIPAC de Davi Dias: Com o setor"/);
    const tela = await (await amb.pedir(`/professor/aluno/${davi}`, { como: orientadora })).text();
    assert.match(tela, /Ata publicada no SIPAC: aguardando o setor de estágios/);
    assert.match(tela, /data-abrir-modal="sipac-passos">[\s\S]*?Corrigir/);
    assert.match(tela, /Desfazer a publicação/);

    // corrigir o número não avisa o setor de novo
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { referencia: '23473.000999/2026-02' } });
    assert.match(amb.flash(orientadora).message, /Número do documento no SIPAC atualizado/);
    assert.equal(await avisosDoSetor(), 1);

    // o setor registra sem digitar o número: vale o informado pelo orientador
    const doSetor = await (await amb.pedir(`/professor/aluno/${davi}`, { como: servidora })).text();
    assert.match(doSetor, /value="23473\.000999\/2026-02"/);
    const acompanhamento = require('../src/models/acompanhamento');
    const linha = (await acompanhamento.listarEstudantes()).find((a) => a.usuario_id === davi);
    assert.deepEqual(linha.pendencias, ['Ata publicada no SIPAC (nº 23473.000999/2026-02): conferir e registrar o recebimento']);
    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: servidora, corpo: {} });
    registro = await publicacao();
    assert.equal(registro.ata_sipac_referencia, '23473.000999/2026-02');
    assert.equal(await avisosDoSetor(), 0);

    // depois do recebimento, o orientador não altera mais a publicação
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { desfazer: '1' } });
    assert.match(amb.flash(orientadora).message, /já registrou o recebimento/);
});

test('desfazer a publicação devolve a etapa ao orientador; reabrir limpa tudo', async () => {
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { referencia: '555' } });
    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { desfazer: '1' } });
    assert.match(amb.flash(orientadora).message, /publicação da ata no SIPAC foi desfeita/);
    assert.equal((await publicacao()).ata_publicada_em, null);
    assert.equal(await avisosDoSetor(), 0);

    await amb.pedir(`/professor/aluno/${davi}/ata-publicada`, { como: orientadora, corpo: { referencia: '556' } });
    await amb.pedir(`/professor/aluno/${davi}/fare/reabrir`, { como: orientadora, corpo: {} });
    const registro = await publicacao();
    assert.equal(registro.ata_publicada_em, null);
    assert.equal(registro.ata_publicada_referencia, null);
});

test('o setor cadastra as instruções que o orientador vê no passo a passo', async () => {
    assert.equal((await amb.pedir('/professor/administracao/sipac', { como: orientadora })).status, 302);
    const tela = await amb.pedir('/professor/administracao/sipac', { como: servidora });
    assert.equal(tela.status, 200);
    await amb.pedir('/professor/administracao/sipac', { como: servidora, corpo: {
        tipo_documento: 'Ata de banca de estágio', unidade_destino: 'Setor de Estágios - Videira', orientacoes: 'Acesso restrito.',
    } });
    assert.match(amb.flash(servidora).message, /Instruções da ata no SIPAC salvas/);
    const passo = await (await amb.pedir(`/professor/aluno/${davi}`, { como: orientadora })).text();
    assert.match(passo, /data-copiar="Ata de banca de estágio"/);
    assert.match(passo, /data-copiar="Setor de Estágios - Videira"/);
    assert.match(passo, /Acesso restrito\./);
});
