// Tela "E-mails automáticos": administrador e setor de estágios ligam e desligam
// cada e-mail que o sistema envia sozinho, e cada envio respeita a escolha.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const atividades = require('../src/models/atividades');
const { usarConfiguracaoEmail: emailConclusao } = require('../src/services/avisoConclusao');
const { usarConfiguracaoEmail: emailBanca } = require('../src/services/conviteBanca');
const prazoBanca = require('../src/scripts/avisarPrazoBanca');
const lembretes = require('../src/scripts/enviarLembretesAtividades');

let amb;
let enviados;
const { admin, servidora, orientadora, supervisor, outroProfessor, ana } = PESSOAS;
const quieto = { log() {}, error() {} };
const configurarEmail = () => ({
    urlAplicacao: 'https://estagios.example.test', remetente: 'estagios@example.test', enderecoRemetente: 'estagios@example.test',
    transporte: { async sendMail(m) { enviados.push(m); return { rejected: [], accepted: [m.to] }; }, close() {} },
});

before(async () => {
    amb = await criarAmbiente();
    emailConclusao(configurarEmail);
    emailBanca(configurarEmail);
});
beforeEach(async () => {
    await amb.semear();
    // a semente apaga usuários em cascata, e a tabela guarda quem alterou: volta ao padrão da migração 035
    await amb.sql(`INSERT INTO configuracoes_emails (chave) VALUES ('conclusao_horas'), ('prazo_banca'), ('lembrete_atividades'), ('convite_banca'), ('relatorio')
        ON CONFLICT (chave) DO UPDATE SET ativo = true, atualizado_em = NULL, atualizado_por = NULL`);
    enviados = [];
});
after(async () => { emailConclusao(null); emailBanca(null); await amb.fechar(); });

// campos repetidos de verdade (ativos=a&ativos=b), como o navegador envia as caixas marcadas
const salvar = (quem, ativos) => amb.pedir('/professor/emails', { como: quem, corpo: new URLSearchParams(ativos.map((a) => ['ativos', a])), metodo: 'POST' });
const ativo = async (chave) => (await amb.sql('SELECT ativo FROM configuracoes_emails WHERE chave = $1', [chave]))[0].ativo;

test('só administrador e setor de estágios abrem a tela; todos os e-mails começam ligados', async () => {
    for (const quem of [admin, servidora]) {
        const resposta = await amb.pedir('/professor/emails', { como: quem });
        assert.equal(resposta.status, 200);
        const html = await resposta.text();
        for (const chave of ['conclusao_horas', 'prazo_banca', 'lembrete_atividades', 'convite_banca']) {
            assert.match(html, new RegExp(`name="ativos" value="${chave}" checked`));
        }
        assert.match(html, /value="relatorio_semanal"/);
    }
    for (const quem of [orientadora, outroProfessor]) {
        assert.equal((await amb.pedir('/professor/emails', { como: quem })).status, 302);
        await salvar(quem, []);
        assert.equal(await ativo('prazo_banca'), true);
    }
    // o setor de estágios chega pela Administração, no menu do perfil, como o administrador
    const comServidora = await (await amb.pedir('/professor/acompanhamento', { como: servidora })).text();
    assert.doesNotMatch(comServidora, /href="\/professor\/emails" class="nav-link/);
    assert.match(comServidora, /href="\/professor\/administracao" class="nav-user-item"/);
    for (const quem of [admin, servidora]) {
        assert.match(await (await amb.pedir('/professor/administracao', { como: quem })).text(), /href="\/professor\/emails" class="action-card"/);
    }
});

test('salvar desliga o que foi desmarcado e registra quem mudou', async () => {
    const resposta = await salvar(servidora, ['conclusao_horas', 'convite_banca']);
    assert.equal(resposta.local, '/professor/emails');
    assert.equal(await ativo('conclusao_horas'), true);
    assert.equal(await ativo('prazo_banca'), false);
    assert.equal(await ativo('lembrete_atividades'), false);
    // o relatório semanal desmarcado também fica desligado
    assert.equal((await amb.sql('SELECT habilitado FROM configuracoes_relatorio_semanal'))[0].habilitado, false);

    const html = await (await amb.pedir('/professor/emails', { como: admin })).text();
    assert.match(html, /Desligado por Sara Servidora em/);
    assert.doesNotMatch(html, /name="ativos" value="prazo_banca" checked/);

    await salvar(admin, ['conclusao_horas', 'prazo_banca', 'lembrete_atividades', 'convite_banca', 'relatorio_semanal']);
    assert.equal(await ativo('prazo_banca'), true);
    assert.equal((await amb.sql('SELECT habilitado FROM configuracoes_relatorio_semanal'))[0].habilitado, true);
});

test('aviso de conclusão das horas desligado não sai na validação, mas o botão manual continua', async () => {
    await salvar(admin, ['prazo_banca', 'lembrete_atividades', 'convite_banca']);
    await amb.sql('UPDATE alunos SET carga_horaria = 2 WHERE usuario_id = $1', [ana]);
    const a = await atividades.criar({ alunoId: ana, data: '2026-11-10', horaInicio: '08:00', horaFim: '10:00', horas: 2, descricao: 'Ensaio' });
    await amb.pedir(`/professor/aluno/${ana}/atividade/${a.id}/validar`, { como: supervisor, corpo: {} });
    assert.equal(enviados.length, 0);
    assert.doesNotMatch(amb.flash(supervisor).message, /avisados por e-mail/);

    await amb.pedir(`/professor/aluno/${ana}/aviso-conclusao`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /Aviso enviado/);
    assert.equal(enviados.length, 3);
});

test('prazo da banca e lembrete de atividades desligados não enviam', async () => {
    await salvar(admin, ['conclusao_horas', 'convite_banca']);
    await amb.sql("UPDATE alunos SET status = 'concluido', horas_cumpridas_em = NOW() - INTERVAL '40 days' WHERE usuario_id = $1", [ana]);
    assert.deepEqual(await prazoBanca.executar({ configurarEmail, logger: quieto }), { enviados: 0, falhas: 0, motivo: 'desativado' });

    await amb.sql("UPDATE alunos SET status = 'em_andamento', relatorio_atualizado_em = NOW() - INTERVAL '10 days' WHERE usuario_id = $1", [ana]);
    assert.equal((await lembretes.executar({ configurarEmail, logger: quieto })).motivo, 'desativado');
    assert.equal(enviados.length, 0);
});

test('convites de banca desligados: a banca é salva e o orientador é avisado de que ninguém recebeu e-mail', async () => {
    await salvar(admin, ['conclusao_horas', 'prazo_banca', 'lembrete_atividades']);
    await amb.sql("UPDATE alunos SET status = 'concluido' WHERE usuario_id = $1", [ana]);
    await amb.sql("INSERT INTO relatorios (aluno_id, versao_estagio, formato, situacao, dados) VALUES ($1, 0, 'escrito', 'aprovado', '{}')", [ana]);
    const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const resposta = await amb.pedir(`/professor/aluno/${ana}/banca`, { como: orientadora, corpo: {
        data: amanha, hora_inicio: '14:00', hora_fim: '15:00', sala: 'Sala 12', link_reuniao: '', observacoes: '',
        avaliador_1_id: String(supervisor), avaliador_2_id: String(outroProfessor), versao: '0',
    } });
    assert.equal(resposta.status, 302);
    assert.match(amb.flash(orientadora).message, /convites de banca por e-mail estão desativados/);
    assert.equal(enviados.length, 0);
    assert.equal((await amb.sql('SELECT situacao FROM bancas WHERE aluno_id = $1', [ana]))[0].situacao, 'agendada');
});

test('o botão de teste envia para quem clicou e mostra o erro exato quando falha', async () => {
    const telas = require('../src/controllers/professor/emails');
    try {
        assert.match(await (await amb.pedir('/professor/emails', { como: servidora })).text(), /Enviar e-mail de teste/);
        telas.usarConfiguracaoEmail(configurarEmail);
        enviados = [];
        const r = await amb.pedir('/professor/emails/teste', { como: servidora, corpo: {} });
        assert.equal(r.local, '/professor/emails');
        assert.match(amb.flash(servidora).message, /E-mail de teste enviado para/);
        assert.equal(enviados.length, 1);
        const [{ email }] = await amb.sql('SELECT email FROM usuarios WHERE id = $1', [servidora]);
        assert.equal(enviados[0].to, email);

        telas.usarConfiguracaoEmail(() => ({
            ...configurarEmail(),
            transporte: { options: { host: 'mailpit-homologacao', port: 1025 }, async sendMail() { const e = new Error('getaddrinfo ENOTFOUND mailpit-homologacao'); e.code = 'EDNS'; throw e; } },
        }));
        await amb.pedir('/professor/emails/teste', { como: servidora, corpo: {} });
        const falha = amb.flash(servidora);
        assert.equal(falha.type, 'error');
        assert.match(falha.message, /servidor mailpit-homologacao:1025\): getaddrinfo ENOTFOUND mailpit-homologacao \[EDNS\]/);

        telas.usarConfiguracaoEmail(() => { throw new Error('Configure APP_URL com a URL pública da aplicação.'); });
        await amb.pedir('/professor/emails/teste', { como: servidora, corpo: {} });
        assert.match(amb.flash(servidora).message, /não foi enviado: Configure APP_URL/);

        assert.equal((await amb.pedir('/professor/emails/teste', { como: orientadora, corpo: {} })).status, 302);
        assert.notEqual(amb.flash(orientadora)?.type, 'success');
    } finally {
        telas.usarConfiguracaoEmail(null);
    }
});
