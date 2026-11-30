// Aviso por e-mail quando o estagiário cumpre as horas: orientador (relatório,
// FAPO e banca), supervisor (FAC) e estudante (relatório e FAA), uma vez por estágio.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const atividades = require('../src/models/atividades');
const { usarConfiguracaoEmail, montarMensagens } = require('../src/services/avisoConclusao');

let amb;
let enviados;
let falhaSmtp;
const { orientadora, supervisor, servidora, ana } = PESSOAS;

before(async () => {
    amb = await criarAmbiente();
    usarConfiguracaoEmail(() => ({
        urlAplicacao: 'https://estagios.example.test', remetente: 'estagios@example.test',
        transporte: { async sendMail(m) { if (falhaSmtp) throw falhaSmtp; enviados.push(m); return { rejected: [] }; } },
    }));
});
beforeEach(async () => {
    await amb.semear();
    enviados = [];
    falhaSmtp = null;
    // Ana: 100 h de carga; 2 h pendentes bastam para concluir com a carga reduzida
    await amb.sql('UPDATE alunos SET carga_horaria = 2 WHERE usuario_id = $1', [ana]);
});
after(async () => { usarConfiguracaoEmail(null); await amb.fechar(); });

const criarAtividade = () => atividades.criar({ alunoId: ana, data: '2026-11-10', horaInicio: '08:00', horaFim: '10:00', horas: 2, descricao: 'Ensaio' });
const validar = (id, acao = 'validar') => amb.pedir(`/professor/aluno/${ana}/atividade/${id}/${acao}`, { como: supervisor, corpo: {} });
const destinatarios = () => enviados.map((m) => m.to.address).sort();

test('ao completar as horas, orientador, supervisor e estudante recebem cada um as suas tarefas', async () => {
    const a = await criarAtividade();
    await validar(a.id);
    assert.match(amb.flash(supervisor).message, /completou a carga horária.*avisados por e-mail/);
    assert.deepEqual(destinatarios(), ['ana@estudante.test', 'orientadora@ifc.edu.br', 'supervisor@ifc.edu.br']);

    const para = (email) => enviados.find((m) => m.to.address === email);
    const doOrientador = para('orientadora@ifc.edu.br');
    assert.match(doOrientador.subject, /relatório, FAPO e banca/);
    assert.match(doOrientador.text, /relatório final de estágio em conjunto com o estudante/);
    assert.match(doOrientador.text, new RegExp(`/professor/aluno/${ana}/fapo`));
    assert.match(doOrientador.text, new RegExp(`/professor/aluno/${ana}/banca`));

    const doSupervisor = para('supervisor@ifc.edu.br');
    assert.match(doSupervisor.subject, /preencha a FAC/);
    assert.match(doSupervisor.text, new RegExp(`/professor/aluno/${ana}/fac`));
    assert.doesNotMatch(doSupervisor.text, /FAPO/);

    const doEstudante = para('ana@estudante.test');
    assert.match(doEstudante.text, /relatório final de estágio em conjunto com seu orientador \(Olga Orientadora\)/);
    assert.match(doEstudante.text, /FAA \(autoavaliação\)/);
    assert.match(doEstudante.text, /\/aluno\/dashboard\?aba=fichas/);
});

test('o aviso sai uma vez por estágio, mesmo se uma atividade for invalidada e validada de novo', async () => {
    const a = await criarAtividade();
    await validar(a.id);
    await validar(a.id, 'invalidar');
    await validar(a.id);
    assert.equal(enviados.length, 3);
    assert.doesNotMatch(amb.flash(supervisor).message, /avisados por e-mail/);
});

test('falha no SMTP avisa o supervisor e deixa o aviso pendente para a próxima conclusão', async () => {
    const a = await criarAtividade();
    falhaSmtp = new Error('SMTP fora do ar');
    await validar(a.id);
    assert.match(amb.flash(supervisor).message, /Não foi possível enviar o aviso por e-mail/);
    assert.equal((await amb.sql('SELECT aviso_conclusao_versao FROM alunos WHERE usuario_id = $1', [ana]))[0].aviso_conclusao_versao, null);

    falhaSmtp = null;
    await validar(a.id, 'invalidar');
    await validar(a.id);
    assert.equal(enviados.length, 3);
});

test('reduzir a carga horária abaixo das horas validadas também avisa', async () => {
    await amb.sql('UPDATE alunos SET carga_horaria = 100 WHERE usuario_id = $1', [ana]);
    const a = await criarAtividade();
    await validar(a.id);
    assert.equal(enviados.length, 0);

    await amb.pedir(`/professor/aluno/${ana}`, { como: servidora, corpo: {
        empresa: 'Agro Vale', carga_horaria: '2', orientador_id: String(orientadora), supervisor_id: String(supervisor),
    } });
    assert.match(amb.flash(servidora).message, /avisados por e-mail/);
    assert.equal(enviados.length, 3);
});

test('estágio arquivado ou encerrado não gera aviso', async () => {
    const { avisarConclusaoDasHoras } = require('../src/services/avisoConclusao');
    await amb.sql("UPDATE alunos SET status = 'concluido', arquivado = true WHERE usuario_id = $1", [ana]);
    assert.deepEqual(await avisarConclusaoDasHoras(ana), { enviado: false });
    await amb.sql('UPDATE alunos SET arquivado = false, encerrado_em = NOW() WHERE usuario_id = $1', [ana]);
    assert.deepEqual(await avisarConclusaoDasHoras(ana), { enviado: false });
    assert.equal(enviados.length, 0);
});

test('a mensagem escapa os nomes e omite quem não tem e-mail', () => {
    const mensagens = montarMensagens({
        aluno_id: 7, aluno_nome: 'Ana <b>', aluno_email: 'ana@x.test', carga_horaria: 60, empresa: 'A & B',
        orientador_nome: 'Olga', orientador_email: 'olga@x.test', supervisor_nome: null, supervisor_email: null,
    }, 'https://x.test');
    assert.deepEqual(mensagens.map((m) => m.papel), ['orientador', 'estudante']);
    assert.match(mensagens[0].html, /Ana &lt;b&gt;/);
    assert.match(mensagens[0].html, /A &amp; B/);
});

test('aba de fichas indica com um selo quem preenche cada ficha', async () => {
    await amb.sql("UPDATE alunos SET status = 'concluido' WHERE usuario_id = $1", [ana]);
    const selo = (html, ficha) => new RegExp(`${ficha}[^<]*<span class="responsavel-ficha"[^>]*><span class="sr-only">Responsável pelo preenchimento: </span>([^<]+)</span>`).exec(html)?.[1];

    const doOrientador = await (await amb.pedir(`/professor/aluno/${ana}?aba=fichas`, { como: orientadora })).text();
    assert.equal(selo(doOrientador, 'FAA · Autoavaliação'), 'Estudante');
    assert.equal(selo(doOrientador, 'FAC · Avaliação do supervisor'), 'Supervisor');
    assert.equal(selo(doOrientador, 'FAPO · Avaliação do orientador'), 'Orientador · você');
    assert.equal(selo(doOrientador, 'Ata da banca'), 'Orientador · você');
    assert.equal(selo(doOrientador, 'Ficha de acompanhamento'), 'Gerada pelo sistema');

    const doSupervisor = await (await amb.pedir(`/professor/aluno/${ana}?aba=fichas`, { como: supervisor })).text();
    assert.equal(selo(doSupervisor, 'FAC · Avaliação do supervisor'), 'Supervisor · você');

    const doEstudante = await (await amb.pedir('/aluno/dashboard?aba=fichas', { como: ana })).text();
    assert.equal(selo(doEstudante, 'FAA · Autoavaliação'), 'Estudante · você');
    assert.equal(selo(doEstudante, 'FAC · Avaliação do supervisor'), 'Supervisor');
    assert.equal(selo(doEstudante, 'FAPO · Avaliação do orientador'), 'Orientador');
    assert.equal(selo(doEstudante, 'Ata da banca'), 'Orientador');
});

// ── Envio manual pelo Acompanhamento ─────────────────────────────────────
const { admin } = PESSOAS;
const enviarAviso = (quem) => amb.pedir(`/professor/aluno/${ana}/aviso-conclusao`, { como: quem, corpo: {} });
const concluirAna = () => amb.sql("UPDATE alunos SET status = 'concluido' WHERE usuario_id = $1", [ana]);

test('setor de estágios envia o aviso pelo Acompanhamento uma vez por dia', async () => {
    await concluirAna();
    const antes = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.match(antes, new RegExp(`action="/professor/aluno/${ana}/aviso-conclusao"`));
    // só para quem cumpriu as horas: Bruno também, os demais não
    assert.doesNotMatch(antes, new RegExp(`action="/professor/aluno/${PESSOAS.carla}/aviso-conclusao"`));

    assert.equal((await enviarAviso(servidora)).local, '/professor/acompanhamento#estudantes');
    assert.match(amb.flash(servidora).message, /Aviso enviado por e-mail/);
    assert.deepEqual(destinatarios(), ['ana@estudante.test', 'orientadora@ifc.edu.br', 'supervisor@ifc.edu.br']);

    // no mesmo dia, o setor não envia de novo: botão desativado e rota recusa
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /já foi enviado hoje/);
    assert.equal(enviados.length, 3);
    const depois = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.doesNotMatch(depois, new RegExp(`action="/professor/aluno/${ana}/aviso-conclusao"`));
    assert.match(depois, /Aviso enviado hoje/);

    // no dia seguinte, pode
    await amb.sql("UPDATE alunos SET aviso_conclusao_manual_em = NOW() - INTERVAL '1 day' WHERE usuario_id = $1", [ana]);
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /Aviso enviado/);
    assert.equal(enviados.length, 6);
});

test('o limite de um envio por dia vale também para o administrador; professor comum não envia', async () => {
    await concluirAna();
    await enviarAviso(admin);
    await enviarAviso(admin);
    assert.match(amb.flash(admin).message, /já foi enviado hoje/);
    // o envio do dia vale para qualquer gestor
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /já foi enviado hoje/);
    assert.equal(enviados.length, 3);
    assert.match(await (await amb.pedir('/professor/acompanhamento', { como: admin })).text(), /Aviso enviado hoje/);

    await enviarAviso(orientadora);
    assert.match(amb.flash(orientadora).message, /Apenas administradores e servidores/);
    assert.equal(enviados.length, 3);
});

test('envio manual: estágio sem horas cumpridas é recusado e falha no SMTP não gasta o envio do dia', async () => {
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /só pode ser enviado para estágios com as horas cumpridas/);

    await concluirAna();
    falhaSmtp = new Error('SMTP fora do ar');
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /Não foi possível enviar o aviso/);
    falhaSmtp = null;
    await enviarAviso(servidora);
    assert.match(amb.flash(servidora).message, /Aviso enviado/);
    assert.equal(enviados.length, 3);
    // o envio manual vale como o aviso automático: validar depois não repete
    assert.equal((await amb.sql('SELECT aviso_conclusao_versao = versao_estagio AS avisado FROM alunos WHERE usuario_id = $1', [ana]))[0].avisado, true);
});

test('todos os e-mails do sistema avisam que são automáticos e trazem o crédito da Fábrica de Software', () => {
    const { montarEmail: emailBanca } = require('../src/services/conviteBanca');
    const { montarEmail: emailResumo } = require('../src/scripts/enviarRelatorioSemanalSupervisores');
    const lembretes = require('../src/scripts/enviarLembretesAtividades');
    const banca = { data: '2030-01-10', hora_inicio: '09:00', hora_fim: '10:00', sala: 'Sala 1', aluno_nome: 'Ana',
        orientador_nome: 'Olga', avaliador_1_nome: 'A1', avaliador_2_nome: 'A2' };
    const [aviso] = montarMensagens({ aluno_id: 1, aluno_nome: 'Ana', aluno_email: 'ana@x.test', carga_horaria: 60 }, 'https://x.test');
    const mensagens = [
        { html: aviso.html, text: aviso.text },
        emailBanca(banca, 'agendada', 'https://x.test'),
        (({ html, texto }) => ({ html, text: texto }))(emailResumo([{ nome: 'Sup', alunos: [] }], 'https://x.test')),
    ];
    const lembrete = lembretes.montarEmail({ nome: 'Ana', carga_horaria: 60 }, 'https://x.test');
    mensagens.push({ html: lembrete.html, text: lembrete.texto });
    for (const { html, text } of mensagens) {
        assert.match(html, /e-mail automático do Sistema de Controle de Estágio do IFC Campus Videira e não precisa ser respondido/);
        assert.match(html, /Desenvolvido pela <a href="https:\/\/fabrica\.videira\.ifc\.edu\.br"[^>]*>Fábrica de Software do IFC Campus Videira<\/a>/);
        assert.match(text, /e-mail automático[\s\S]*não precisa ser respondido/);
        assert.match(text, /Desenvolvido pela Fábrica de Software do IFC Campus Videira: https:\/\/fabrica\.videira\.ifc\.edu\.br/);
    }
    assert.equal(mensagens.length, 4);
});

test('Acompanhamento: ações em ícones, pendências discretas e detalhes numa janela', async () => {
    await concluirAna();
    const html = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    // na linha: botão de detalhes e ações só com ícone (rótulo para leitores de tela)
    assert.match(html, new RegExp(`data-abrir-modal="detalhes-${ana}"[^>]*aria-label="Ver detalhes de Ana Andrade"`));
    assert.match(html, /class="btn-acao" title="Arquivar" aria-label="Arquivar Ana Andrade"/);
    // a janela traz os dados, as pendências e as mesmas ações com texto
    const janela = new RegExp(`<dialog class="modal" id="detalhes-${ana}"[\\s\\S]*?</dialog>`).exec(html)?.[0] || '';
    assert.match(janela, /Olga Orientadora/);
    assert.match(janela, /Saulo Supervisor/);
    assert.match(janela, /Pendências/);
    assert.match(janela, /Abrir ficha do estudante/);
    assert.match(janela, /Enviar aviso<\/button>/);
    assert.match(janela, /Arquivar<\/button>/);
    // pendências na linha só como contagem; a lista completa fica na janela
    const linhaComPendencia = /<button type="button" class="acomp-pendencias"[^>]*>[\s\S]*?<\/button>/.exec(html)?.[0] || '';
    assert.match(linhaComPendencia, /\d+\s*<\/button>$/);
    assert.doesNotMatch(html, /class="acomp-pendencia"/);
});
