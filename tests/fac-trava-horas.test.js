// Depois que o supervisor registra a FAC, as horas validadas ficam travadas:
// a avaliação já as considerou, então não podem mais ser invalidadas.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');

let amb;
const { externo, bruno } = PESSOAS;

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

const registrarFac = () => amb.sql(`INSERT INTO facs (aluno_id, supervisor_id, supervisor_nome, empresa, curso, periodo, notas,
    atividades, comentarios, local_assinatura, data_assinatura)
    SELECT usuario_id, $2, 'Elisa Externa', empresa, curso, 'Período',
        '[8,8,8,8,8,8,8,8,8,8]'::jsonb, 'Atividades', '', 'Videira', '2026-11-12'
    FROM alunos WHERE usuario_id = $1`, [bruno, externo]);
const validadaDoBruno = async () => (await amb.sql("SELECT id FROM atividades WHERE aluno_id = $1 AND status_validacao = 'validada'", [bruno]))[0].id;
const situacao = async (id) => (await amb.sql('SELECT status_validacao FROM atividades WHERE id = $1', [id]))[0].status_validacao;

test('sem FAC, o supervisor ainda pode invalidar uma atividade validada', async () => {
    const id = await validadaDoBruno();
    await amb.pedir(`/professor/aluno/${bruno}/atividade/${id}/invalidar`, { como: externo, corpo: {} });
    assert.equal(amb.flash(externo).type, 'success');
    assert.equal(await situacao(id), 'invalidada');
});

test('com a FAC registrada, a atividade validada não pode ser invalidada', async () => {
    await registrarFac();
    const id = await validadaDoBruno();

    const tela = await (await amb.pedir(`/professor/aluno/${bruno}?aba=atividades`, { como: externo })).text();
    assert.match(tela, /A FAC já foi registrada: as atividades validadas ficam travadas/);
    assert.match(tela, /Validação travada pela FAC/);
    assert.doesNotMatch(tela, new RegExp(`atividade/${id}/invalidar`));

    await amb.pedir(`/professor/aluno/${bruno}/atividade/${id}/invalidar`, { como: externo, corpo: {} });
    const aviso = amb.flash(externo);
    assert.equal(aviso.type, 'error');
    assert.match(aviso.message, /FAC já foi registrada/);
    assert.equal(await situacao(id), 'validada');
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [bruno]))[0].status, 'concluido');
});

test('com a FAC registrada, atividades pendentes ainda podem ser validadas ou recusadas', async () => {
    await registrarFac();
    const [{ id: pendente }] = await amb.sql(`INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, status_validacao)
        VALUES ($1, '2026-10-06', '08:00', '09:00', 1, 'Revisão', 'pendente') RETURNING id`, [bruno]);
    await amb.pedir(`/professor/aluno/${bruno}/atividade/${pendente}/invalidar`, { como: externo, corpo: {} });
    assert.equal(await situacao(pendente), 'invalidada');
    await amb.pedir(`/professor/aluno/${bruno}/atividade/${pendente}/validar`, { como: externo, corpo: {} });
    assert.equal(await situacao(pendente), 'validada');
    // validada agora, também fica travada
    await amb.pedir(`/professor/aluno/${bruno}/atividade/${pendente}/invalidar`, { como: externo, corpo: {} });
    assert.equal(await situacao(pendente), 'validada');
});
