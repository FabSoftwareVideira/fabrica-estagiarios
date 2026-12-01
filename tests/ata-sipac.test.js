// Ata da banca no SIPAC: depois que o orientador conclui a ata no sistema, ela
// segue assinada pela banca ao setor de estágios pelo SIPAC (fora do sistema).
// O setor de estágios registra o recebimento, e isso conclui o processo.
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
    assert.match(doOrientador, /falta o envio pelo SIPAC/);
    assert.match(doOrientador, /colha a assinatura dos membros da banca/);
    assert.doesNotMatch(doOrientador, /Marcar ata como recebida/);

    const doSetor = await (await amb.pedir(`/professor/aluno/${davi}`, { como: servidora })).text();
    assert.match(doSetor, /Marcar ata como recebida no SIPAC/);
    assert.match(doSetor, /Aguardando ata no SIPAC/);

    const doEstudante = await (await amb.pedir('/aluno/dashboard', { como: davi })).text();
    assert.match(doEstudante, /Falta o seu orientador enviar a ata assinada/);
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
    assert.ok(daviLinha.pendencias.includes('Ata da banca ainda não recebida pelo SIPAC'));

    await amb.pedir(`/professor/aluno/${davi}/ata-sipac`, { como: servidora, corpo: { voltar: 'acompanhamento' } });
    estudantes = await acompanhamento.listarEstudantes();
    daviLinha = estudantes.find((a) => a.usuario_id === davi);
    assert.equal(daviLinha.etapa, 'encerrado');
    assert.deepEqual(daviLinha.pendencias, []);
});
