// npm run limpar:dev: apaga os dados de estágio e mantém os usuários.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { executar, TABELAS } = require('../src/scripts/limparDev');

let amb;
const ambienteOriginal = { APP_ENV: process.env.APP_ENV, HOMOLOGACAO: process.env.HOMOLOGACAO };

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => {
    Object.assign(process.env, ambienteOriginal);
    for (const [k, v] of Object.entries(ambienteOriginal)) if (v === undefined) delete process.env[k];
    await amb.fechar();
});

const contar = async (tabela) => Number((await amb.sql(`SELECT COUNT(*) AS n FROM ${tabela}`))[0].n);

test('limpa o estágio, devolve os estudantes à lista de espera e mantém os usuários', async () => {
    process.env.APP_ENV = 'development'; delete process.env.HOMOLOGACAO;
    const usuarios = await contar('usuarios');
    const professores = await contar('professores');
    const [anaAntes] = await amb.sql('SELECT matricula, curso FROM alunos WHERE usuario_id = $1', [PESSOAS.ana]);
    assert.ok(await contar('atividades') > 0);

    await executar();

    for (const tabela of [...TABELAS, 'concedentes']) assert.equal(await contar(tabela), 0, tabela);
    assert.equal(await contar('usuarios'), usuarios);
    assert.equal(await contar('professores'), professores);
    const alunos = await amb.sql('SELECT usuario_id, matricula, curso, status, supervisor_id, orientador_id, encerrado_em, arquivado FROM alunos');
    assert.ok(alunos.length > 0);
    for (const a of alunos) {
        assert.equal(a.status, 'lista_espera');
        assert.equal(a.supervisor_id, null); assert.equal(a.orientador_id, null);
        assert.equal(a.encerrado_em, null); assert.equal(a.arquivado, false);
    }
    const ana = alunos.find((a) => a.usuario_id === PESSOAS.ana);
    assert.equal(ana.matricula, anaAntes.matricula);
    assert.equal(ana.curso, anaAntes.curso);
});

test('recusa rodar fora do desenvolvimento', async () => {
    process.env.APP_ENV = 'production';
    await assert.rejects(executar(), /só roda no ambiente de desenvolvimento/);
    process.env.APP_ENV = 'development'; process.env.HOMOLOGACAO = '1';
    await assert.rejects(executar(), /só roda no ambiente de desenvolvimento/);
    delete process.env.HOMOLOGACAO;
    assert.ok(await contar('atividades') > 0);
});
