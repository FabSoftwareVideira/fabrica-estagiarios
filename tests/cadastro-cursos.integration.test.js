const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente } = require('./helpers/ambiente');
const { CURSOS } = require('../src/config/cursos');
const { concluir } = require('../src/models/cadastrosEstudantes');

test('o primeiro cadastro aceita todos os cursos disponíveis na ficha', async (t) => {
    const ambiente = await criarAmbiente();
    t.after(() => ambiente.fechar());

    for (const [indice, curso] of CURSOS.entries()) {
        const usuario = await concluir({
            nome: 'Estudante de Teste',
            email: 'curso-' + indice + '@example.test',
            matricula: String(2026000100 + indice),
            curso,
            dados: { curso },
        });
        const [registro] = await ambiente.sql(
            `SELECT alunos.curso, alunos.status, estagios_rascunhos.enviado_em
             FROM alunos JOIN estagios_rascunhos ON estagios_rascunhos.aluno_id = alunos.usuario_id
             WHERE alunos.usuario_id = $1`, [usuario.id]
        );
        assert.equal(registro.curso, curso);
        assert.equal(registro.status, 'lista_espera');
        assert.ok(registro.enviado_em);
    }
});
