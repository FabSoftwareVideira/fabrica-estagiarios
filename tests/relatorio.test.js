// Relatório descritivo de estágio: o estudante com as horas cumpridas escreve
// (Informática) ou envia o PDF, o orientador aprova ou devolve, todos são
// avisados por e-mail e o relatório aprovado vai anexado ao convite da banca.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const avisoRelatorio = require('../src/services/avisoRelatorio');
const conviteBanca = require('../src/services/conviteBanca');
const { pendenciasParaEnvio, lerDados } = require('../src/models/relatorios');

let amb;
let enviados;
const { orientadora, externo, outroProfessor, servidora, ana, bruno } = PESSOAS;

const transporte = () => ({
    urlAplicacao: 'https://estagios.example.test', remetente: 'estagios@example.test', enderecoRemetente: 'estagios@example.test',
    transporte: { async sendMail(m) { enviados.push(m); return { rejected: [] }; } },
});

before(async () => {
    amb = await criarAmbiente();
    avisoRelatorio.usarConfiguracaoEmail(transporte);
    conviteBanca.usarConfiguracaoEmail(transporte);
});
beforeEach(async () => { await amb.semear(); enviados = []; });
after(async () => {
    avisoRelatorio.usarConfiguracaoEmail(null);
    conviteBanca.usarConfiguracaoEmail(null);
    await amb.fechar();
});

const completo = () => {
    const corpo = new URLSearchParams({
        area: 'Tecnologia da Informação',
        empresa_localizacao: 'Rua A, 10, Videira', empresa_fundacao: 'Fundada em 1990', empresa_areas: 'Agronegócio',
        empresa_setores: 'TI', empresa_funcionarios: 'De 10 a 49', empresa_clientes: 'Produtores da região',
        final_contribuicoes: 'Aprendi muito.', final_dificuldades: 'Prazos.', final_disciplinas: 'Programação.', final_observacoes: 'Nenhuma.',
    });
    [['Inventário de computadores', '2026-10-01', '2026-10-10', '20'], ['Suporte aos usuários', '2026-10-11', '2026-10-30', '30,5']]
        .forEach(([nome, inicio, fim, horas]) => {
            corpo.append('atividade_nome', nome);
            corpo.append('atividade_setor', 'TI');
            corpo.append('atividade_inicio', inicio);
            corpo.append('atividade_fim', fim);
            corpo.append('atividade_horas', horas);
            corpo.append('atividade_objetivo', 'Organizar o parque de máquinas');
            corpo.append('atividade_descricao', `Descrição de ${nome}.`);
        });
    return corpo;
};
const situacao = async (id = bruno) => (await amb.sql('SELECT situacao FROM relatorios WHERE aluno_id = $1', [id]))[0]?.situacao;
const enviarPdf = (conteudo, como = bruno, nome = 'Relatório final.pdf') => fetch(`${amb.url}/aluno/relatorio/arquivo`, {
    method: 'POST', redirect: 'manual',
    headers: { 'x-usuario': String(como), 'content-type': 'application/pdf', 'x-nome-arquivo': encodeURIComponent(nome) },
    body: conteudo,
});

test('o relatório só abre depois das horas cumpridas', async () => {
    const r = await amb.pedir('/aluno/relatorio', { como: ana });
    assert.equal(r.local, '/aluno/dashboard?aba=fichas');
    assert.match(amb.flash(ana).message, /depois que as suas horas forem validadas/);

    const tela = await (await amb.pedir('/aluno/relatorio', { como: bruno })).text();
    assert.match(tela, /Escrever no sistema/);
    assert.match(tela, /Enviar o PDF/);
    const painel = await (await amb.pedir('/aluno/dashboard?aba=fichas', { como: bruno })).text();
    assert.match(painel, /Relatório de estágio/);
    assert.match(painel, /href="\/aluno\/relatorio"/);
});

test('relatório escrito: rascunho, pendências e envio ao orientador com aviso', async () => {
    let r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { acao: 'rascunho', area: 'TI' } });
    assert.match(amb.flash(bruno).message, /Rascunho do relatório salvo/);
    assert.equal(await situacao(), 'rascunho');

    r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { acao: 'enviar', area: 'TI', atividade_nome: 'Só o nome' } });
    assert.equal(r.local, '/aluno/relatorio?etapa=revisao');
    assert.match(amb.flash(bruno).message, /falta preencher: 3\.1 Localização/);
    assert.equal(await situacao(), 'rascunho');
    assert.equal(enviados.length, 0);

    const corpo = completo();
    corpo.set('acao', 'enviar');
    r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    assert.match(amb.flash(bruno).message, /enviado ao orientador.*avisado por e-mail/);
    assert.equal(await situacao(), 'enviado');
    const [salvo] = await amb.sql('SELECT dados FROM relatorios WHERE aluno_id = $1', [bruno]);
    assert.equal(salvo.dados.atividades.length, 2, 'as duas atividades chegam como lista');
    assert.equal(salvo.dados.atividades[1].horas, '30.5');

    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].to.address, 'orientadora@ifc.edu.br');
    assert.match(enviados[0].text, /\/professor\/aluno\/202\/relatorio/);
    assert.match(enviados[0].text, /não precisa ser respondido|automático/i);

    // enviado: o estudante não altera mais
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { acao: 'rascunho', area: 'Outra' } });
    assert.match(amb.flash(bruno).message, /não pode ser alterado/);
    const tela = await (await amb.pedir('/aluno/relatorio', { como: bruno })).text();
    assert.match(tela, /Aguardando a avaliação do orientador/);
    assert.doesNotMatch(tela, /Salvar rascunho/);

    const pdf = await amb.pedir('/aluno/relatorio/pdf', { como: bruno });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
});

test('o orientador devolve com parecer, o estudante ajusta e o orientador aprova', async () => {
    const corpo = completo();
    corpo.set('acao', 'enviar');
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    enviados = [];

    // quem não é responsável não vê; o supervisor externo também não
    assert.equal((await amb.pedir(`/professor/aluno/${bruno}/relatorio`, { como: outroProfessor })).local, '/professor/inicio');
    assert.notEqual((await amb.pedir(`/professor/aluno/${bruno}/relatorio`, { como: externo })).status, 200);
    // a gestão consulta, mas não avalia
    const daServidora = await (await amb.pedir(`/professor/aluno/${bruno}/relatorio`, { como: servidora })).text();
    assert.doesNotMatch(daServidora, /Aprovar o relatório/);
    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: servidora, corpo: { decisao: 'aprovar' } });
    assert.equal(await situacao(), 'enviado');

    const tela = await (await amb.pedir(`/professor/aluno/${bruno}/relatorio`, { como: orientadora })).text();
    assert.match(tela, /Aprovar o relatório/);
    assert.match(tela, /Inventário de computadores/);

    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'devolver', parecer: '' } });
    assert.match(amb.flash(orientadora).message, /escreva o que o estudante precisa ajustar/);
    assert.equal(await situacao(), 'enviado');

    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'devolver', parecer: 'Detalhe a atividade 2.' } });
    assert.match(amb.flash(orientadora).message, /devolvido para ajustes.*estudante foi avisado/);
    assert.equal(await situacao(), 'devolvido');
    assert.equal(enviados.at(-1).to.address, 'bruno@estudante.test');
    assert.match(enviados.at(-1).subject, /precisa de ajustes/);
    assert.match(enviados.at(-1).text, /Detalhe a atividade 2\./);
    assert.match(await (await amb.pedir('/aluno/relatorio', { como: bruno })).text(), /Detalhe a atividade 2\./);

    await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    assert.equal(await situacao(), 'enviado');

    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'aprovar', parecer: '' } });
    assert.match(amb.flash(orientadora).message, /Relatório aprovado/);
    assert.equal(await situacao(), 'aprovado');
    assert.match(enviados.at(-1).subject, /foi aprovado/);
    const [r] = await amb.sql('SELECT jsonb_array_length(historico) AS eventos, avaliado_por FROM relatorios WHERE aluno_id = $1', [bruno]);
    assert.equal(r.eventos, 4);
    assert.equal(r.avaliado_por, orientadora);

    // aprovado: não volta a ser avaliado
    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'devolver', parecer: 'x' } });
    assert.match(amb.flash(orientadora).message, /não está aguardando avaliação/);
});

test('envio em PDF: aceita só PDF e manda ao orientador', async () => {
    let r = await enviarPdf('isto não é pdf');
    assert.equal(r.status, 400);
    assert.match((await r.json()).mensagem, /em PDF/);

    r = await enviarPdf(Buffer.from('%PDF-1.4\n%fim\n'));
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
    const [salvo] = await amb.sql('SELECT formato, situacao, arquivo_nome, arquivo_tamanho FROM relatorios WHERE aluno_id = $1', [bruno]);
    assert.deepEqual(salvo, { formato: 'pdf', situacao: 'rascunho', arquivo_nome: 'Relatório final.pdf', arquivo_tamanho: 14 });

    await amb.pedir('/aluno/relatorio/enviar', { como: bruno, corpo: {} });
    assert.equal(await situacao(), 'enviado');
    assert.equal(enviados[0].to.address, 'orientadora@ifc.edu.br');

    const pdf = await amb.pedir(`/professor/aluno/${bruno}/relatorio/pdf`, { como: orientadora });
    assert.equal(Buffer.from(await pdf.arrayBuffer()).toString(), '%PDF-1.4\n%fim\n');

    // enviado: não troca o arquivo
    r = await enviarPdf(Buffer.from('%PDF-1.4\nnovo\n'));
    assert.equal(r.status, 409);
});

test('fora da Informática o relatório é só em PDF', async () => {
    await amb.sql("UPDATE alunos SET curso = 'Curso Técnico de Agropecuária Integrado ao Ensino Médio' WHERE usuario_id = $1", [bruno]);
    const tela = await (await amb.pedir('/aluno/relatorio', { como: bruno })).text();
    assert.doesNotMatch(tela, /Escrever no sistema/);
    assert.match(tela, /Enviar o relatório em PDF/);
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo: completo() });
    assert.match(amb.flash(bruno).message, /enviado em PDF/);
    assert.equal(await situacao(), undefined);
});

test('o relatório aprovado vai anexado ao convite da banca', async () => {
    const corpo = completo();
    corpo.set('acao', 'enviar');
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala)
        VALUES ($1, $2, $3, $4, CURRENT_DATE + 7, '14:00', '15:00', 'Sala 12')`, [bruno, orientadora, outroProfessor, servidora]);
    enviados = [];

    // a aprovação depois do agendamento manda o relatório aos participantes
    await amb.pedir(`/professor/aluno/${bruno}/relatorio/avaliar`, { como: orientadora, corpo: { decisao: 'aprovar' } });
    assert.match(amb.flash(orientadora).message, /relatório foi enviado aos participantes/);
    const convite = enviados.find((m) => m.icalEvent);
    assert.ok(convite, 'convite com o relatório');
    assert.equal(convite.attachments.length, 1);
    assert.match(convite.attachments[0].filename, /^Relatorio-Estagio-.*\.pdf$/);
    assert.equal(convite.attachments[0].content.subarray(0, 5).toString(), '%PDF-');
    assert.match(convite.text, /relatório de estágio aprovado/i);

    // e segue também nos convites seguintes
    const bancas = require('../src/models/bancas');
    enviados = [];
    await conviteBanca.notificarBanca(await bancas.buscarPorAluno(bruno), 'remarcada');
    assert.equal(enviados[0].attachments.length, 1);
    enviados = [];
    await conviteBanca.notificarBanca(await bancas.buscarPorAluno(bruno), 'cancelada');
    assert.equal(enviados[0].attachments, undefined);
});

test('sem relatório aprovado, o convite da banca segue sem anexo', async () => {
    await amb.sql(`INSERT INTO bancas (aluno_id, orientador_id, avaliador_1_id, avaliador_2_id, data, hora_inicio, hora_fim, sala)
        VALUES ($1, $2, $3, $4, CURRENT_DATE + 7, '14:00', '15:00', 'Sala 12')`, [bruno, orientadora, outroProfessor, servidora]);
    const bancas = require('../src/models/bancas');
    await conviteBanca.notificarBanca(await bancas.buscarPorAluno(bruno), 'agendada');
    assert.equal(enviados[0].attachments, undefined);
    assert.doesNotMatch(enviados[0].text, /relatório de estágio aprovado/i);
});

test('o e-mail do relatório pode ser desligado', async () => {
    await amb.sql("INSERT INTO configuracoes_emails (chave, ativo) VALUES ('relatorio', false) ON CONFLICT (chave) DO UPDATE SET ativo = false");
    const corpo = completo();
    corpo.set('acao', 'enviar');
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    assert.equal(await situacao(), 'enviado');
    assert.equal(enviados.length, 0);
    assert.doesNotMatch(amb.flash(bruno).message, /e-mail/);
});

test('pendências e leitura do formulário', () => {
    const dados = lerDados({ area: ' TI ', atividade_nome: ['A', ''], atividade_horas: ['8,5', ''], atividade_inicio: ['2026-02-30', ''] });
    assert.equal(dados.area, 'TI');
    assert.equal(dados.atividades.length, 1, 'atividade vazia é descartada');
    assert.equal(dados.atividades[0].horas, '8.5');
    assert.equal(dados.atividades[0].inicio, '', 'data inválida é descartada');
    const faltando = pendenciasParaEnvio(dados);
    assert.ok(faltando.includes('3.1 Localização da empresa'));
    assert.ok(faltando.some((f) => /^atividade 1: setor, início, fim, objetivo, descrição$/.test(f)));
});

test('relatório em etapas: começa pela escolha, vem preenchido com o sistema e salva etapa por etapa', async () => {
    // primeira visita: tela inicial com as duas formas
    let tela = await (await amb.pedir('/aluno/relatorio', { como: bruno })).text();
    assert.match(tela, /Como funciona/);
    assert.match(tela, /href="\/aluno\/relatorio\?etapa=estagio"/);

    // etapa 1: dados do sistema já aparecem
    tela = await (await amb.pedir('/aluno/relatorio?etapa=estagio', { como: bruno })).text();
    assert.match(tela, /Bruno Brito/);
    assert.match(tela, /Agro Vale/);
    assert.match(tela, /05\/10\/2026 a 05\/10\/2026/, 'período pelos registros validados');
    assert.match(tela, /aria-current="step"/);

    let r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { etapa: 'estagio', acao: 'avancar', area: 'Fruticultura' } });
    assert.equal(r.local, '/aluno/relatorio?etapa=empresa');
    assert.equal(await situacao(), 'rascunho');

    // a área sugere o setor da empresa; salvar a empresa não apaga a área
    tela = await (await amb.pedir('/aluno/relatorio?etapa=empresa', { como: bruno })).text();
    assert.match(tela, /name="empresa_setores"[^>]*value="Fruticultura"/);
    r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { etapa: 'empresa', acao: 'voltar', empresa_localizacao: 'Videira' } });
    assert.equal(r.local, '/aluno/relatorio?etapa=estagio');
    let [salvo] = await amb.sql('SELECT dados FROM relatorios WHERE aluno_id = $1', [bruno]);
    assert.equal(salvo.dados.area, 'Fruticultura');
    assert.equal(salvo.dados.empresa.localizacao, 'Videira');

    // atividades sugeridas a partir do diário (uma por mês)
    tela = await (await amb.pedir('/aluno/relatorio?etapa=atividades', { como: bruno })).text();
    assert.match(tela, /ponto de partida com o seu diário/);
    assert.match(tela, /05\/10: Manejo do pomar/);
    assert.match(tela, /name="atividade_inicio" value="2026-10-05"/);
    assert.match(tela, /name="atividade_horas"[^>]*value="4"/);

    // o indicador de etapas leva direto a outra etapa salvando a atual
    r = await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { etapa: 'consideracoes', ir: 'revisao', final_contribuicoes: 'Muitas.' } });
    assert.equal(r.local, '/aluno/relatorio?etapa=revisao');
    [salvo] = await amb.sql('SELECT dados FROM relatorios WHERE aluno_id = $1', [bruno]);
    assert.equal(salvo.dados.finais.contribuicoes, 'Muitas.');
    assert.equal(salvo.dados.area, 'Fruticultura');

    // revisão aponta o que falta e não deixa enviar; sem ?etapa, abre a primeira etapa com pendência
    tela = await (await amb.pedir('/aluno/relatorio?etapa=revisao', { como: bruno })).text();
    assert.match(tela, /Falta preencher/);
    assert.match(tela, /value="enviar"[^>]*disabled/);
    assert.equal((await amb.pedir('/aluno/relatorio', { como: bruno })).status, 200);
    assert.match(await (await amb.pedir('/aluno/relatorio', { como: bruno })).text(), /name="etapa" value="empresa"/);

    // completo, envia a partir da revisão
    const corpo = completo();
    corpo.set('acao', 'rascunho');
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo });
    tela = await (await amb.pedir('/aluno/relatorio?etapa=revisao', { como: bruno })).text();
    assert.match(tela, /Tudo preenchido/);
    await amb.pedir('/aluno/relatorio', { como: bruno, corpo: { etapa: 'revisao', acao: 'enviar' } });
    assert.equal(await situacao(), 'enviado');
});

test('cada campo do relatório tem limite de caracteres, mais curto na apresentação da empresa', async () => {
    const dados = lerDados({ empresa_localizacao: 'x'.repeat(500), empresa_funcionarios: '9'.repeat(50), final_contribuicoes: 'y'.repeat(5000), atividade_descricao: 'z'.repeat(5000), atividade_nome: 'n'.repeat(500) });
    assert.equal(dados.empresa.localizacao.length, 120);
    assert.equal(dados.empresa.funcionarios, '', 'só vale uma das faixas');
    assert.equal(lerDados({ empresa_funcionarios: 'De 50 a 99' }).empresa.funcionarios, 'De 50 a 99');
    assert.equal(dados.finais.contribuicoes.length, 800);
    assert.equal(dados.atividades[0].descricao.length, 1500);
    assert.equal(dados.atividades[0].nome.length, 100);

    const tela = await (await amb.pedir('/aluno/relatorio?etapa=empresa', { como: bruno })).text();
    assert.match(tela, /<input type="text" id="empresa_fundacao"[^>]*maxlength="30"/);
    assert.match(tela, /type="radio" name="empresa_funcionarios" value="Até 9"/);
    assert.match(tela, /<textarea id="empresa_areas"[^>]*maxlength="200"/);
    assert.match(tela, /data-contador>0\/120</);
});

test('a carga horária do relatório é a validada, mesmo acima do mínimo', async () => {
    await amb.sql(`INSERT INTO atividades (aluno_id, data, horas, descricao, status_validacao, avaliado_por)
        VALUES (202, '2026-10-20', 3.5, 'Poda', 'validada', 14), (202, '2026-10-21', 2, 'Colheita', 'pendente', NULL)`);
    const tela = await (await amb.pedir('/aluno/relatorio?etapa=estagio', { como: bruno })).text();
    assert.match(tela, /7,5h <small class="text-muted">\(validadas; mínimo do estágio: 4h\)/);
    assert.match(tela, /05\/10\/2026 a 20\/10\/2026/);
});
