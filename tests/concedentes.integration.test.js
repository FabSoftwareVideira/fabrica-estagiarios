// Concedentes cadastradas pelo setor de estágios e os dados complementares do
// estágio: ano do curso, auxílio estudantil, CPF do supervisor, atividades
// previstas, tipo (obrigatório ou não), remuneração e o limite semanal de horas.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const desligamentos = require('../src/models/desligamentos');

let amb;
const { admin, servidora, orientadora, supervisor, ana, carla } = PESSOAS;
const CNPJ = '11.222.333/0001-81';
const CPF_SUPERVISOR = '529.982.247-25';
const ATIVIDADES = 'Preparar mudas no viveiro, registrar a irrigação diária e auxiliar no controle de pragas.';

before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

async function cadastrarConcedente(nome = 'Agro Vale Ltda', documento = CNPJ) {
    const r = await amb.pedir('/professor/concedentes', { como: servidora, corpo: { nome, documento } });
    assert.equal(r.status, 302, await r.text());
    return (await amb.sql('SELECT id FROM concedentes WHERE nome = $1', [nome]))[0].id;
}

// corpo completo da inclusão de um estágio para um estudante da lista de espera
const inclusao = (concedenteId, extra = {}) => ({
    modo: 'existente', aluno_id: String(carla), orientador_id: String(orientadora), supervisor_id: String(supervisor),
    concedente_id: String(concedenteId), carga_horaria: '120', ano_curso: '3', auxilio_estudantil: 'on',
    atividades_previstas: ATIVIDADES, tipo_estagio: 'obrigatorio', supervisor_cpf: CPF_SUPERVISOR, ...extra,
});

// ── Cadastro de concedentes ───────────────────────────────────────────────
test('concedentes: só o setor de estágios e a administração cadastram', async () => {
    assert.equal((await amb.pedir('/professor/concedentes', { como: servidora })).status, 200);
    assert.equal((await amb.pedir('/professor/concedentes', { como: admin })).status, 200);
    assert.equal((await amb.pedir('/professor/concedentes', { como: orientadora })).local, '/professor/inicio');
    await amb.pedir('/professor/concedentes', { como: orientadora, corpo: { nome: 'Intrusa', documento: CNPJ } });
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM concedentes'))[0].n, 0);
    // o setor encontra o cadastro no topo do acompanhamento, junto de Indicadores e Incluir estágio (fora do menu)
    const acompanhamento = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.match(acompanhamento, /Indicadores<\/a>\s*<a href="\/professor\/concedentes"[^>]*>[\s\S]*?Concedentes<\/a>\s*<a href="\/professor\/estagios\/novo"/);
    assert.doesNotMatch(acompanhamento.slice(0, acompanhamento.indexOf('<main')), /\/professor\/concedentes/);
});

test('concedentes: CPF ou CNPJ válido, guardado só com os números e sem repetir', async () => {
    const recusar = async (corpo, mensagem) => {
        const r = await amb.pedir('/professor/concedentes', { como: servidora, corpo });
        assert.equal(r.status, 422);
        const html = await r.text();
        assert.match(html, mensagem);
        assert.match(html, new RegExp(`value="${corpo.nome}"`));
    };
    await recusar({ nome: 'Agro Vale', documento: '11.222.333/0001-80' }, /O CNPJ informado não é válido/);
    await recusar({ nome: 'Pessoa Física', documento: '529.982.247-24' }, /O CPF informado não é válido/);
    await recusar({ nome: 'Sem Documento', documento: '1234' }, /CPF \(11 números\) ou o CNPJ \(14 números\)/);

    await cadastrarConcedente('Agro Vale Ltda', CNPJ);
    await cadastrarConcedente('Maria Produtora Rural', CPF_SUPERVISOR);
    assert.deepEqual(await amb.sql('SELECT nome, documento FROM concedentes ORDER BY nome'), [
        { nome: 'Agro Vale Ltda', documento: '11222333000181' },
        { nome: 'Maria Produtora Rural', documento: '52998224725' },
    ]);
    await recusar({ nome: 'Duplicada', documento: '11222333000181' }, /Já existe uma concedente com este CPF\/CNPJ/);

    const lista = await (await amb.pedir('/professor/concedentes?q=11.222', { como: servidora })).text();
    assert.match(lista, /11\.222\.333\/0001-81/);
    assert.doesNotMatch(lista, /Maria Produtora Rural/);
});

test('concedentes: editar o nome atualiza os estágios em andamento; desativada sai das opções', async () => {
    const id = await cadastrarConcedente();
    await amb.sql('UPDATE alunos SET concedente_id = $1, empresa = $2 WHERE usuario_id = $3', [id, 'Agro Vale Ltda', ana]);

    await amb.pedir(`/professor/concedentes/${id}`, { como: servidora, corpo: { nome: 'Agro Vale S.A.', documento: CNPJ } });
    assert.match(amb.flash(servidora).message, /estágios em andamento/);
    assert.equal((await amb.sql('SELECT empresa FROM alunos WHERE usuario_id = $1', [ana]))[0].empresa, 'Agro Vale S.A.');
    assert.match(await (await amb.pedir(`/professor/concedentes?editar=${id}`, { como: servidora })).text(), /value="11\.222\.333\/0001-81"/);

    await amb.pedir(`/professor/concedentes/${id}/ativo`, { como: servidora, corpo: { ativo: 'false' } });
    assert.match(amb.flash(servidora).message, /desativada/);
    assert.doesNotMatch(await (await amb.pedir('/professor/estagios/novo', { como: servidora })).text(), /Agro Vale S\.A\./);
    // quem já tinha continua vendo a concedente na edição
    assert.match(await (await amb.pedir(`/professor/aluno/${ana}`, { como: servidora })).text(), /Agro Vale S\.A\. \(inativa\)/);

    await amb.pedir(`/professor/concedentes/${id}/ativo`, { como: servidora, corpo: { ativo: 'true' } });
    assert.match(await (await amb.pedir('/professor/estagios/novo', { como: servidora })).text(), /Agro Vale S\.A\./);
    await amb.pedir('/professor/concedentes/9999/ativo', { como: servidora, corpo: { ativo: 'true' } });
    assert.match(amb.flash(servidora).message, /não encontrada/);
});

// ── Inclusão pelo setor de estágios ──────────────────────────────────────
test('inclusão: grava ano, auxílio, concedente, atividades, tipo e o CPF do supervisor', async () => {
    const id = await cadastrarConcedente();
    const tela = await (await amb.pedir('/professor/estagios/novo', { como: servidora })).text();
    for (const trecho of ['Finalizado (integralizado)', 'Recebe auxílio estudantil / bolsa permanência', 'CPF do supervisor', 'Atividades previstas',
        'Descreva tarefas específicas, evitando termos genéricos', 'Estágio remunerado', 'data-titulo="Concedente"']) {
        assert.ok(tela.includes(trecho), trecho);
    }

    const r = await amb.pedir('/professor/estagios', { como: servidora, corpo: inclusao(id) });
    assert.equal(r.local, `/professor/aluno/${carla}`);
    const [aluno] = await amb.sql(`SELECT status, empresa, concedente_id, ano_curso, auxilio_estudantil, atividades_previstas,
        estagio_obrigatorio, remunerado FROM alunos WHERE usuario_id = $1`, [carla]);
    assert.deepEqual(aluno, { status: 'em_andamento', empresa: 'Agro Vale Ltda', concedente_id: id, ano_curso: '3', auxilio_estudantil: true,
        atividades_previstas: ATIVIDADES, estagio_obrigatorio: true, remunerado: false });
    assert.equal((await amb.sql('SELECT cpf FROM professores WHERE usuario_id = $1', [supervisor]))[0].cpf, '52998224725');

    // a ficha mostra os dados novos
    const ficha = await (await amb.pedir(`/professor/aluno/${carla}`, { como: servidora })).text();
    for (const trecho of ['11.222.333/0001-81', '3º ano', 'recebe auxílio estudantil', 'Obrigatório · não remunerado', 'Atividades previstas:']) {
        assert.ok(ficha.includes(trecho), trecho);
    }
    // o auxílio estudantil fica com a orientação e o setor de estágios, não com o supervisor
    const doSupervisor = await (await amb.pedir(`/professor/aluno/${carla}`, { como: supervisor })).text();
    assert.ok(doSupervisor.includes('3º ano'));
    assert.doesNotMatch(doSupervisor, /auxílio estudantil/);
});

test('inclusão: cada problema volta para a etapa dele, sem perder o que foi digitado', async () => {
    const id = await cadastrarConcedente();
    const enviar = async (extra) => {
        const r = await amb.pedir('/professor/estagios', { como: servidora, corpo: inclusao(id, extra) });
        assert.equal(r.status, 422);
        return r.text();
    };
    let html = await enviar({ ano_curso: '' });
    assert.match(html, /Informe o ano do curso/);
    assert.match(html, /data-wizard-inicio="1"/);

    html = await enviar({ remunerado: 'on' });
    assert.match(html, /Estágio obrigatório não é remunerado/);
    assert.match(html, /data-wizard-inicio="4"/);
    assert.ok(html.includes(ATIVIDADES), 'as atividades digitadas voltam para a tela');

    assert.match(await enviar({ atividades_previstas: 'Apoio geral.' }), /tarefas específicas \(pelo menos 30 caracteres\)/);
    assert.match(await enviar({ supervisor_cpf: '123.456.789-00' }), /CPF do supervisor não é válido/);
    assert.match(await enviar({ supervisor_cpf: '' }), /Informe o CPF do supervisor/);
    assert.match(await enviar({ concedente_id: '' }), /peça o cadastro ao setor de estágios/);
    assert.match(await enviar({ tipo_estagio: '' }), /obrigatório ou não obrigatório/);
    assert.equal((await amb.sql('SELECT status FROM alunos WHERE usuario_id = $1', [carla]))[0].status, 'lista_espera');

    // não obrigatório pode ser remunerado; sem supervisor não há CPF a pedir
    const ok = await amb.pedir('/professor/estagios', { como: servidora,
        corpo: inclusao(id, { tipo_estagio: 'nao_obrigatorio', remunerado: 'on', supervisor_id: '', supervisor_cpf: '', auxilio_estudantil: '' }) });
    assert.equal(ok.local, `/professor/aluno/${carla}`);
    const [aluno] = await amb.sql('SELECT estagio_obrigatorio, remunerado, auxilio_estudantil FROM alunos WHERE usuario_id = $1', [carla]);
    assert.deepEqual(aluno, { estagio_obrigatorio: false, remunerado: true, auxilio_estudantil: false });
});

test('horário: até 6 horas por dia e 30 por semana', async () => {
    const id = await cadastrarConcedente();
    const dias = (n, inicio, fim) => ({ dias_trabalho: Array.from({ length: n }, (_, i) => String(i + 1)),
        ...Object.fromEntries(Array.from({ length: n }, (_, i) => [[`horario_inicio_${i + 1}`, inicio], [`horario_fim_${i + 1}`, fim]]).flat()) });

    // pares campo/valor: as caixas de dias marcados vão uma por uma, como no navegador
    const pares = (corpo) => Object.entries(corpo).flatMap(([chave, valor]) => [].concat(valor).map((item) => [chave, item]));
    const acima = await amb.pedir('/professor/estagios', { como: servidora, corpo: pares(inclusao(id, dias(6, '07:00', '13:00'))) });
    assert.equal(acima.status, 422);
    const html = await acima.text();
    assert.match(html, /soma 36 horas na semana; o limite é de 30 horas semanais/);
    assert.match(html, /data-wizard-inicio="5"/);

    const ok = await amb.pedir('/professor/estagios', { como: servidora, corpo: pares(inclusao(id, dias(5, '07:00', '13:00'))) });
    assert.equal(ok.local, `/professor/aluno/${carla}`);
    assert.equal(Object.keys((await amb.sql('SELECT horario_trabalho FROM alunos WHERE usuario_id = $1', [carla]))[0].horario_trabalho).length, 5);
});

// ── Aprovação do cadastro ─────────────────────────────────────────────────
test('aprovação: pede os mesmos dados e, com erro, volta com o formulário preenchido', async () => {
    const id = await cadastrarConcedente();
    const corpo = { versao_estagio: '0', orientador_id: String(orientadora), supervisor_id: String(supervisor), concedente_id: String(id),
        carga_horaria: '90', ano_curso: 'integralizado', atividades_previstas: ATIVIDADES, tipo_estagio: 'obrigatorio', supervisor_cpf: CPF_SUPERVISOR };

    const tela = await (await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora })).text();
    assert.match(tela, /data-titulo="Concedente"/);
    assert.match(tela, /name="ano_curso"/);

    const erro = await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora, corpo: { ...corpo, remunerado: 'on' } });
    assert.equal(erro.status, 422);
    const html = await erro.text();
    assert.match(html, /Estágio obrigatório não é remunerado/);
    assert.match(html, /value="integralizado" checked/);
    assert.ok(html.includes(ATIVIDADES));

    assert.equal((await amb.pedir(`/professor/cadastro-aluno/${carla}`, { como: servidora, corpo })).local, '/professor/dashboard');
    const [aluno] = await amb.sql('SELECT status, ano_curso, concedente_id, empresa FROM alunos WHERE usuario_id = $1', [carla]);
    assert.deepEqual(aluno, { status: 'em_andamento', ano_curso: 'integralizado', concedente_id: id, empresa: 'Agro Vale Ltda' });
});

// ── Editar estágio ────────────────────────────────────────────────────────
test('edição: estágio antigo sem concedente continua editável; os dados novos podem ser completados', async () => {
    const id = await cadastrarConcedente();
    const base = { versao_estagio: '0', orientador_id: String(orientadora), supervisor_id: String(supervisor), carga_horaria: '110',
        ano_curso: '', tipo_estagio: '', atividades_previstas: '', concedente_id: '' };

    // só troca a carga: a empresa antiga (sem cadastro) fica como estava
    await amb.pedir(`/professor/aluno/${ana}`, { como: orientadora, corpo: base });
    assert.equal(amb.flash(orientadora).type, 'success');
    assert.deepEqual((await amb.sql('SELECT empresa, carga_horaria, concedente_id FROM alunos WHERE usuario_id = $1', [ana]))[0],
        { empresa: 'Agro Vale', carga_horaria: 110, concedente_id: null });
    assert.match(await (await amb.pedir(`/professor/aluno/${ana}`, { como: orientadora })).text(), /Manter: Agro Vale \(sem cadastro\)/);

    // completar os dados novos e escolher a concedente cadastrada
    await amb.pedir(`/professor/aluno/${ana}`, { como: orientadora, corpo: { ...base, concedente_id: String(id), ano_curso: '1',
        tipo_estagio: 'nao_obrigatorio', remunerado: 'on', atividades_previstas: ATIVIDADES, supervisor_cpf: CPF_SUPERVISOR } });
    assert.equal(amb.flash(orientadora).type, 'success');
    assert.deepEqual((await amb.sql('SELECT empresa, concedente_id, ano_curso, remunerado FROM alunos WHERE usuario_id = $1', [ana]))[0],
        { empresa: 'Agro Vale Ltda', concedente_id: id, ano_curso: '1', remunerado: true });

    // a regra do obrigatório vale também na edição
    await amb.pedir(`/professor/aluno/${ana}`, { como: orientadora, corpo: { ...base, concedente_id: String(id), tipo_estagio: 'obrigatorio', remunerado: 'on' } });
    assert.match(amb.flash(orientadora).message, /Estágio obrigatório não é remunerado/);
    assert.equal((await amb.sql('SELECT remunerado FROM alunos WHERE usuario_id = $1', [ana]))[0].remunerado, true);
});

// Sem a ficha nova. Com ela, o estágio obrigatório pode ser remunerado e o curso vai até o 5º ano (migração 048).
test('o banco recusa estágio obrigatório remunerado e ano do curso inválido', async () => {
    await assert.rejects(amb.sql('UPDATE alunos SET estagio_obrigatorio = true, remunerado = true WHERE usuario_id = $1', [ana]), /alunos_obrigatorio_nao_remunerado/);
    await assert.rejects(amb.sql("UPDATE alunos SET ano_curso = '6' WHERE usuario_id = $1", [ana]), /alunos_ano_curso_valido/);
});

// ── Desligamento ──────────────────────────────────────────────────────────
test('desligar tira a concedente do estágio; cancelar o desligamento devolve', async () => {
    const id = await cadastrarConcedente();
    await amb.sql('UPDATE alunos SET concedente_id = $1, empresa = $2 WHERE usuario_id = $3', [id, 'Agro Vale Ltda', ana]);
    const { id: desligamentoId } = await desligamentos.desligar(ana, supervisor, 0, false);
    assert.deepEqual((await amb.sql('SELECT empresa, concedente_id FROM alunos WHERE usuario_id = $1', [ana]))[0], { empresa: null, concedente_id: null });
    await desligamentos.reverter(desligamentoId, supervisor, false);
    assert.deepEqual((await amb.sql('SELECT empresa, concedente_id FROM alunos WHERE usuario_id = $1', [ana]))[0], { empresa: 'Agro Vale Ltda', concedente_id: id });
});

// ── Importação por CSV ────────────────────────────────────────────────────
test('importação: prévia linha a linha, depois grava só as novas', async () => {
    const idExistente = await cadastrarConcedente('Agro Vale Ltda', CNPJ);
    await amb.sql('UPDATE alunos SET concedente_id = $1, empresa = $2 WHERE usuario_id = $3', [idExistente, 'Agro Vale Ltda', ana]);
    const csv = ['nome;cpf_cnpj', 'Agro Vale S.A.;11.222.333/0001-81', 'Maria Produtora Rural;529.982.247-25',
        'Cooperativa Sul;11.444.777/0001-61', 'Com erro;11.444.777/0001-60'].join('\r\n');

    // só o setor importa
    await amb.pedir('/professor/concedentes/importar', { como: orientadora, corpo: { conteudo: csv } });
    assert.equal(amb.flash(orientadora).type, 'error');

    const previa = await amb.pedir('/professor/concedentes/importar', { como: servidora, corpo: { conteudo: csv } });
    assert.equal(previa.status, 200);
    const html = await previa.text();
    assert.match(html, /Conferir a importação/);
    assert.match(html, /<strong>2<\/strong> nova\(s\)/);
    assert.match(html, /Já cadastrada como &#34;Agro Vale Ltda&#34;|Já cadastrada como "Agro Vale Ltda"/);
    assert.match(html, /CNPJ inválido/);
    assert.match(html, /Importar 2 concedente\(s\)/);
    // a prévia não grava nada
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM concedentes'))[0].n, 1);

    const r = await amb.pedir('/professor/concedentes/importar/confirmar', { como: servidora, corpo: { conteudo: csv } });
    assert.equal(r.local, '/professor/concedentes');
    assert.equal(amb.flash(servidora).message, 'Importação concluída: 2 concedente(s) cadastrada(s), 2 linha(s) ignorada(s) por erro ou por já existir.');
    assert.deepEqual(await amb.sql('SELECT nome, documento, criado_por FROM concedentes ORDER BY nome'), [
        { nome: 'Agro Vale Ltda', documento: '11222333000181', criado_por: servidora },
        { nome: 'Cooperativa Sul', documento: '11444777000161', criado_por: servidora },
        { nome: 'Maria Produtora Rural', documento: '52998224725', criado_por: servidora },
    ]);

    // importar de novo não duplica; com "atualizar nomes", corrige o nome e o estágio em andamento
    await amb.pedir('/professor/concedentes/importar/confirmar', { como: servidora, corpo: { conteudo: csv, atualizar_nomes: 'on' } });
    assert.match(amb.flash(servidora).message, /0 concedente\(s\) cadastrada\(s\), 1 com o nome atualizado/);
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM concedentes'))[0].n, 3);
    assert.equal((await amb.sql('SELECT empresa FROM alunos WHERE usuario_id = $1', [ana]))[0].empresa, 'Agro Vale S.A.');

    await amb.pedir('/professor/concedentes/importar/confirmar', { como: servidora, corpo: { conteudo: csv } });
    assert.match(amb.flash(servidora).message, /Nada a importar/);
});

test('importação: arquivo sem as colunas volta com o aviso e o conteúdo; modelo para baixar', async () => {
    const r = await amb.pedir('/professor/concedentes/importar', { como: servidora, corpo: { conteudo: 'empresa;telefone\nA;123' } });
    assert.equal(r.status, 422);
    const html = await r.text();
    assert.match(html, /Não encontrei as colunas/);
    assert.match(html, /<details class="card importacao-csv" open>/);
    assert.match(html, /empresa;telefone/);

    const modelo = await amb.pedir('/professor/concedentes/modelo.csv', { como: servidora });
    assert.equal(modelo.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.match(modelo.headers.get('content-disposition'), /modelo-concedentes\.csv/);
    assert.match(await modelo.text(), /^\uFEFF?nome;cpf_cnpj/);
});
