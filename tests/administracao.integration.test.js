// Administração: contas, papéis, aprovação de supervisores externos,
// arquivamento de estagiários e o relatório semanal.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS, CURSO } = require('./helpers/ambiente');
const { ADMIN_PRINCIPAL_EMAIL } = require('../src/config/constants');

let amb;
let enviados = [];
let falhaSmtp = null;
const { admin, servidora, orientadora, supervisor, externo, externoPendente, outroProfessor, ana, carla, eva } = PESSOAS;

before(async () => {
    amb = await criarAmbiente({
        // o envio manual do relatório usa o SMTP configurado; aqui ele só registra a mensagem
        antesDasRotas() {
            require('../src/services/email').obterConfiguracaoEmail = () => ({
                urlAplicacao: 'https://estagios.example.test', remetente: 'Estágios <estagios@example.test>',
                enderecoRemetente: 'estagios@example.test',
                transporte: { async sendMail(m) { if (falhaSmtp) throw falhaSmtp; enviados.push(m); } },
            });
        },
    });
});
beforeEach(async () => { await amb.semear(); enviados = []; falhaSmtp = null; });
after(async () => { await amb.fechar(); });

test('administração: completa para o administrador, só configurações do setor para o setor de estágios', async () => {
    assert.equal((await amb.pedir('/professor/administracao', { como: admin })).status, 200);
    assert.equal((await amb.pedir('/professor/administracao', { como: orientadora })).local, '/professor/dashboard');
    // o setor de estágios tem a sua Administração: e-mails e supervisores externos, sem usuários e papéis
    const doSetor = await (await amb.pedir('/professor/administracao', { como: servidora })).text();
    assert.match(doSetor, /href="\/professor\/emails" class="action-card"/);
    assert.match(doSetor, /Supervisores externos/);
    assert.doesNotMatch(doSetor, /Usuários e papéis/);
    assert.match(doSetor, /href="\/professor\/administracao" class="nav-user-item"/);
    assert.match(amb.flash(orientadora).message, /Apenas administradores/);
    assert.equal((await amb.pedir('/professor/professores', { como: admin })).local, '/professor/usuarios');
    assert.equal((await amb.pedir('/professor/cadastros', { como: admin })).local, '/professor/usuarios');
});

test('o acompanhamento geral é do administrador e do setor de estágios', async () => {
    for (const quem of [admin, servidora]) {
        const r = await amb.pedir('/professor/acompanhamento', { como: quem });
        assert.equal(r.status, 200);
        assert.match(await r.text(), /Ana Andrade/);
    }
    assert.equal((await amb.pedir('/professor/acompanhamento', { como: orientadora })).local, '/professor/dashboard');
});

// ── Ativar/desativar e excluir contas ────────────────────────────────────
test('desativar conta: regras de proteção e efeito na sessão', async () => {
    await amb.sql("INSERT INTO usuarios (id, nome, email, tipo, nome_confirmado) VALUES (30, 'Principal', $1, 'professor', true)", [ADMIN_PRINCIPAL_EMAIL]);
    const casos = [
        [`/professor/usuarios/${admin}/ativo`, { ativo: 'false' }, /própria conta/],
        ['/professor/usuarios/9999/ativo', { ativo: 'false' }, /não encontrado/],
        ['/professor/usuarios/30/ativo', { ativo: 'false' }, /administrador principal/],
        [`/professor/usuarios/${ana}/ativo`, { ativo: 'talvez' }, /inválido/],
    ];
    for (const [rota, corpo, mensagem] of casos) {
        await amb.pedir(rota, { como: admin, corpo });
        assert.match(amb.flash(admin).message, mensagem, rota);
    }

    await amb.pedir(`/professor/usuarios/${ana}/ativo`, { como: admin, corpo: { ativo: 'false' } });
    assert.match(amb.flash(admin).message, /desativado/);
    assert.equal((await amb.pedir('/aluno/dashboard', { como: ana })).status, 403);

    await amb.pedir(`/professor/usuarios/${ana}/ativo`, { como: admin, corpo: { ativo: 'true' } });
    assert.equal(amb.flash(admin).message, 'Usuário ativado.');
    assert.equal((await amb.pedir('/aluno/dashboard', { como: ana })).status, 200);

    // o setor de estágios também desativa contas, menos as de administrador; o orientador não
    await amb.pedir(`/professor/usuarios/${ana}/ativo`, { como: servidora, corpo: { ativo: 'false' } });
    assert.equal(amb.flash(servidora).message, 'Usuário desativado. As sessões abertas serão encerradas.');
    await amb.pedir(`/professor/usuarios/${admin}/ativo`, { como: servidora, corpo: { ativo: 'false' } });
    assert.match(amb.flash(servidora).message, /só podem ser alteradas por um administrador/);
    assert.equal((await amb.sql('SELECT ativo FROM usuarios WHERE id = $1', [admin]))[0].ativo, true);
    await amb.pedir(`/professor/usuarios/${ana}/ativo`, { como: orientadora, corpo: { ativo: 'true' } });
    assert.match(amb.flash(orientadora).message, /Apenas administradores e servidores/);
});

test('setor de estágios gerencia usuários, mas não concede nem retira o papel de administrador', async () => {
    const lista = await (await amb.pedir('/professor/usuarios', { como: servidora })).text();
    assert.match(lista, /Gerenciar usuários/);
    assert.match(lista, new RegExp(`href="/professor/usuarios/${orientadora}/editar"`));
    // conta de administrador: sem editar, desativar ou excluir
    assert.doesNotMatch(lista, new RegExp(`href="/professor/usuarios/${admin}/editar"`));
    assert.doesNotMatch(lista, new RegExp(`/professor/usuarios/${admin}/(ativo|excluir)`));
    assert.match(lista, /conta de administrador, sem alterações/);
    assert.equal((await amb.pedir(`/professor/usuarios/${admin}/editar`, { como: servidora })).local, '/professor/usuarios');

    // no formulário, a caixa de administrador fica travada
    const form = await (await amb.pedir(`/professor/usuarios/${orientadora}/editar`, { como: servidora })).text();
    assert.match(form, /name="papeis" value="admin"\s*disabled data-travado/);
    assert.match(form, /só pode ser concedido ou retirado por um administrador/);

    // mesmo forjando o formulário, ninguém vira administrador pelo setor
    const papeis = (id) => amb.sql('SELECT cargo, papel_servidor FROM professores WHERE usuario_id = $1', [id]);
    await amb.pedir(`/professor/usuarios/${orientadora}`, { como: servidora, corpo: new URLSearchParams([
        ['nome', 'Olga Orientadora'], ['email', 'orientadora@ifc.edu.br'], ['tipo', 'interno'],
        ['papeis', 'admin'], ['papeis', 'orientador'], ['papeis', 'supervisor'], ['papeis', 'servidor']]), metodo: 'POST' });
    assert.deepEqual(await papeis(orientadora), [{ cargo: 'comum', papel_servidor: true }]);
    await amb.pedir(`/professor/usuarios/${orientadora}/papeis`, { como: servidora, corpo: new URLSearchParams([['papeis', 'admin'], ['papeis', 'orientador'], ['papeis', 'supervisor']]), metodo: 'POST' });
    assert.equal((await papeis(orientadora))[0].cargo, 'comum');
    await amb.pedir('/professor/usuarios', { como: servidora, corpo: new URLSearchParams([
        ['tipo', 'interno'], ['nome', 'Nova Conta'], ['email', 'nova@ifc.edu.br'], ['papeis', 'admin'], ['papeis', 'servidor']]), metodo: 'POST' });
    const nova = await amb.sql("SELECT p.cargo, p.papel_servidor FROM professores p JOIN usuarios u ON u.id = p.usuario_id WHERE u.email = 'nova@ifc.edu.br'");
    assert.deepEqual(nova, [{ cargo: 'comum', papel_servidor: true }]);
    // nem retira o papel de quem já é administrador
    await amb.pedir(`/professor/usuarios/${admin}/papeis`, { como: servidora, corpo: new URLSearchParams([['papeis', 'servidor']]), metodo: 'POST' });
    assert.equal((await papeis(admin))[0].cargo, 'admin');
    // o administrador continua podendo conceder
    await amb.pedir(`/professor/usuarios/${outroProfessor}/papeis`, { como: admin, corpo: new URLSearchParams([['papeis', 'admin'], ['papeis', 'orientador']]), metodo: 'POST' });
    assert.equal((await papeis(outroProfessor))[0].cargo, 'admin');
});

test('excluir conta só quando não há vínculos', async () => {
    await amb.pedir(`/professor/usuarios/${admin}/excluir`, { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /própria conta/);
    await amb.pedir('/professor/usuarios/9999/excluir', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /não encontrado/);
    await amb.pedir(`/professor/usuarios/${orientadora}/excluir`, { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /vínculo com estágios/);
    // o setor de estágios segue a mesma regra
    await amb.pedir(`/professor/usuarios/${orientadora}/excluir`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /vínculo com estágios/);
    // estudante com estágio definido, mesmo sem atividades, também tem vínculo
    await amb.pedir(`/professor/usuarios/${ana}/excluir`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /vínculo com estágios/);

    await amb.pedir(`/professor/usuarios/${outroProfessor}/excluir`, { como: admin, corpo: {} });
    assert.equal(amb.flash(admin).message, 'Usuário excluído com sucesso.');
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM usuarios WHERE id = $1', [outroProfessor]))[0].n, 0);
});

// ── Papéis e cargo ───────────────────────────────────────────────────────
test('papéis: só contas internas, nunca os próprios, e sem largar estudantes', async () => {
    const papeis = (id, lista) => amb.pedir(`/professor/usuarios/${id}/papeis`, { como: admin, corpo: lista.map((p) => ['papeis', p]) });

    await papeis(externo, ['supervisor']);
    assert.match(amb.flash(admin).message, /contas internas/);
    await papeis(admin, ['servidor']);
    assert.match(amb.flash(admin).message, /próprios papéis/);
    await papeis(outroProfessor, []);
    assert.match(amb.flash(admin).message, /ao menos um papel/);
    await papeis(orientadora, ['supervisor']);
    assert.match(amb.flash(admin).message, /ainda orienta 3 estudante/);
    await papeis(supervisor, ['orientador']);
    assert.match(amb.flash(admin).message, /ainda supervisiona/);

    await papeis(outroProfessor, ['servidor', 'admin', 'desconhecido']);
    assert.match(amb.flash(admin).message, /Papéis de Otto Outro atualizados: Administrador, Servidor/);
    const [p] = await amb.sql('SELECT cargo, papel_servidor, papel_orientador, papel_supervisor FROM professores WHERE usuario_id = $1', [outroProfessor]);
    assert.deepEqual(p, { cargo: 'admin', papel_servidor: true, papel_orientador: false, papel_supervisor: false });
});

test('o administrador principal sempre mantém o papel de administrador', async () => {
    await amb.sql("INSERT INTO usuarios (id, nome, email, tipo, nome_confirmado) VALUES (30, 'Principal', $1, 'professor', true)", [ADMIN_PRINCIPAL_EMAIL]);
    await amb.sql("INSERT INTO professores (usuario_id, cargo) VALUES (30, 'admin')");
    await amb.pedir('/professor/usuarios/30/papeis', { como: admin, corpo: { papeis: 'servidor' } });
    const [p] = await amb.sql('SELECT cargo, papel_servidor FROM professores WHERE usuario_id = 30');
    assert.deepEqual(p, { cargo: 'admin', papel_servidor: true });
});

test('cargo: troca de comum para administrador; supervisor externo não tem cargo', async () => {
    await amb.pedir(`/professor/professores/${outroProfessor}/cargo`, { como: admin, corpo: { cargo: 'admin' } });
    assert.equal(amb.flash(admin).message, 'Cargo atualizado com sucesso.');
    assert.equal((await amb.sql('SELECT cargo FROM professores WHERE usuario_id = $1', [outroProfessor]))[0].cargo, 'admin');

    await amb.pedir(`/professor/professores/${externo}/cargo`, { como: admin, corpo: { cargo: 'admin' } });
    assert.match(amb.flash(admin).message, /não pode ser alterado/);

    // o próprio cargo fica como está
    await amb.pedir(`/professor/professores/${admin}/cargo`, { como: admin, corpo: { cargo: 'comum' } });
    assert.equal((await amb.sql('SELECT cargo FROM professores WHERE usuario_id = $1', [admin]))[0].cargo, 'admin');
});

test('aprovar supervisor externo: setor de estágios ou administrador', async () => {
    await amb.pedir(`/professor/supervisores/${externoPendente}/aprovar`, { como: orientadora, corpo: {} });
    assert.match(amb.flash(orientadora).message, /Apenas administradores e servidores/);

    await amb.pedir(`/professor/usuarios/${externoPendente}/aprovar`, { como: servidora, corpo: {} });
    assert.equal(amb.flash(servidora).message, 'Supervisor externo aprovado.');
    assert.equal((await amb.sql('SELECT aprovado FROM professores WHERE usuario_id = $1', [externoPendente]))[0].aprovado, true);

    await amb.pedir(`/professor/supervisores/${externoPendente}/aprovar`, { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /já aprovada/);
    await amb.pedir(`/professor/usuarios/${servidora}/aprovar`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /própria solicitação/);
});

// ── Matrícula só com números em todos os cadastros feitos pela equipe ────
test('equipe não grava matrícula com letras ou símbolos', async () => {
    const dados = { nome: 'Ana Andrade', email: 'ana@estudante.test', curso: CURSO };
    await amb.pedir(`/professor/aluno/${ana}/dados`, { como: servidora, corpo: { ...dados, matricula: 'MAT-01' } });
    assert.match(amb.flash(servidora).message, /apenas números/);
    await amb.pedir(`/professor/aluno/${ana}/dados`, { como: servidora, corpo: { ...dados, matricula: '2025 008076' } });
    assert.equal((await amb.sql('SELECT matricula FROM alunos WHERE usuario_id = $1', [ana]))[0].matricula, '2025008076');

    await amb.pedir(`/professor/usuarios/${ana}`, { como: admin, corpo: { ...dados, matricula: 'x1' } });
    assert.match(amb.flash(admin).message, /apenas números/);

    await amb.pedir('/professor/usuarios', { como: admin, corpo: { tipo: 'aluno', nome: 'Gil Gomes', email: 'gil@estudante.test', curso: dados.curso, matricula: '20A5' } });
    assert.match(amb.flash(admin).message, /apenas números/);
    assert.equal((await amb.sql("SELECT COUNT(*)::int AS n FROM usuarios WHERE email = 'gil@estudante.test'"))[0].n, 0);

    const inclusao = await amb.pedir('/professor/estagios', { como: servidora, corpo: { modo: 'novo', nome: 'Gil Gomes', email: 'gil@estudante.test', curso: dados.curso, matricula: 'GIL01', orientador_id: String(orientadora) } });
    assert.equal(inclusao.status, 422);
    assert.match(await inclusao.text(), /apenas números/);
});

// ── Arquivar, desarquivar e excluir estagiário ───────────────────────────
test('arquivar: quem tem vínculo arquiva o encerrado; estágio em andamento só o setor de estágios e o administrador', async () => {
    const arquivado = async (id) => (await amb.sql('SELECT arquivado FROM alunos WHERE usuario_id = $1', [id]))[0].arquivado;
    await amb.pedir(`/professor/aluno/${ana}/arquivar`, { como: outroProfessor, corpo: {} });
    assert.match(amb.flash(outroProfessor).message, /não pode arquivar/);

    await amb.pedir(`/professor/aluno/${ana}/arquivar`, { como: orientadora, corpo: {} });
    assert.equal(amb.flash(orientadora).message, 'Esse estagiário não pode ser arquivado.');
    assert.equal(await arquivado(ana), false);

    assert.equal((await amb.pedir(`/professor/aluno/${PESSOAS.davi}/arquivar`, { como: orientadora, corpo: {} })).local, '/professor/dashboard');
    assert.match(amb.flash(orientadora).message, /arquivado com sucesso/);
    assert.equal(await arquivado(PESSOAS.davi), true);

    // a gestão arquiva em qualquer etapa e volta para o Acompanhamento
    assert.equal((await amb.pedir(`/professor/aluno/${ana}/arquivar`, { como: admin, corpo: {} })).local, '/professor/acompanhamento#estudantes');
    assert.equal(await arquivado(ana), true);

    assert.equal((await amb.pedir(`/professor/aluno/${ana}/desarquivar`, { como: orientadora, corpo: {} })).local, '/professor/dashboard?arquivados=1');
    assert.equal(await arquivado(ana), false);
    assert.equal((await amb.pedir('/professor/arquivados', { como: orientadora })).local, '/professor/dashboard?arquivados=1');

    // o setor de estágios também, e o retorno respeita a lista de onde a ação partiu
    assert.equal((await amb.pedir(`/professor/aluno/${ana}/arquivar`, { como: servidora, corpo: { voltar: 'acompanhamento' } })).local, '/professor/acompanhamento#estudantes');
    assert.equal(await arquivado(ana), true);
    assert.equal((await amb.pedir(`/professor/aluno/${ana}/desarquivar`, { como: servidora, corpo: { voltar: 'acompanhamento-arquivados' } })).local, '/professor/acompanhamento?arquivados=1#estudantes');
    assert.equal(await arquivado(ana), false);
    assert.equal((await amb.pedir(`/professor/aluno/${ana}/arquivar`, { como: servidora, corpo: { voltar: 'https://outro.example.test' } })).local, '/professor/acompanhamento#estudantes');
    assert.equal((await amb.pedir('/professor/arquivados', { como: servidora })).local, '/professor/acompanhamento?arquivados=1#estudantes');
});

test('excluir estagiário: setor de estágios ou administrador, só arquivado e sem registros', async () => {
    await amb.pedir(`/professor/aluno/${eva}/excluir`, { como: orientadora, corpo: {} });
    assert.match(amb.flash(orientadora).message, /Apenas administradores e servidores do setor de estágios/);
    await amb.pedir('/professor/aluno/9999/excluir', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /não encontrado/);

    await amb.sql("INSERT INTO atividades (aluno_id, data, horas, descricao) VALUES ($1, '2026-11-10', 1, 'x')", [eva]);
    const comRegistros = await amb.pedir(`/professor/aluno/${eva}/excluir`, { como: admin, corpo: {} });
    assert.equal(comRegistros.local, '/professor/acompanhamento?arquivados=1#estudantes');
    assert.match(amb.flash(admin).message, /possui registros ou vínculos/);

    // só depois de arquivado
    await amb.pedir(`/professor/aluno/${carla}/excluir`, { como: servidora, corpo: {} });
    assert.match(amb.flash(servidora).message, /Arquive o estagiário antes/);
    await amb.sql('UPDATE alunos SET arquivado = true WHERE usuario_id = $1', [carla]);
    await amb.pedir(`/professor/aluno/${carla}/excluir`, { como: servidora, corpo: {} });
    assert.equal(amb.flash(servidora).message, 'Estagiário excluído definitivamente.');
    assert.equal((await amb.sql('SELECT COUNT(*)::int AS n FROM usuarios WHERE id = $1', [carla]))[0].n, 0);
});

// ── Relatório semanal ────────────────────────────────────────────────────
test('relatório semanal: programação em intervalos de 15 minutos', async () => {
    assert.equal((await amb.pedir('/professor/relatorio-semanal', { como: admin })).status, 200);
    for (const corpo of [{ dia_semana: '7', horario: '08:00' }, { dia_semana: '1', horario: '08:10' }, { dia_semana: '1', horario: '24:00' }]) {
        await amb.pedir('/professor/relatorio-semanal', { como: admin, corpo });
        assert.match(amb.flash(admin).message, /intervalos de 15 minutos/, JSON.stringify(corpo));
    }
    await amb.pedir('/professor/relatorio-semanal', { como: admin, corpo: { dia_semana: '5', horario: '17:45', habilitado: 'on' } });
    assert.match(amb.flash(admin).message, /ativado/);
    const [config] = await amb.sql("SELECT habilitado, dia_semana, TO_CHAR(horario, 'HH24:MI') AS horario FROM configuracoes_relatorio_semanal");
    assert.deepEqual(config, { habilitado: true, dia_semana: 5, horario: '17:45' });

    await amb.pedir('/professor/relatorio-semanal', { como: admin, corpo: { dia_semana: '5', horario: '17:45' } });
    assert.match(amb.flash(admin).message, /desativado/);
});

test('relatório semanal: envio manual em uma mensagem com os supervisores em cópia oculta', async () => {
    await amb.pedir('/professor/relatorio-semanal/enviar-agora', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /1 supervisor\(es\) em cópia oculta, com 1 estudante/);
    assert.equal(enviados.length, 1);
    assert.deepEqual(enviados[0].bcc, ['supervisor@ifc.edu.br']);
    assert.match(enviados[0].text, /Ana Andrade/);
    assert.match(enviados[0].html, /https:\/\/estagios\.example\.test\/professor\/aluno\/201/);

    // sem ninguém que aceite receber
    await amb.sql('UPDATE professores SET receber_relatorio_semanal = false');
    await amb.pedir('/professor/relatorio-semanal/enviar-agora', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /Nenhum professor elegível/);

    // credencial recusada pelo SMTP
    await amb.sql('UPDATE professores SET receber_relatorio_semanal = true');
    falhaSmtp = Object.assign(new Error('Invalid login'), { code: 'EAUTH' });
    await amb.pedir('/professor/relatorio-semanal/enviar-agora', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /rejeitou as credenciais SMTP/);
    falhaSmtp = new Error('timeout');
    await amb.pedir('/professor/relatorio-semanal/enviar-agora', { como: admin, corpo: {} });
    assert.match(amb.flash(admin).message, /Não foi possível enviar o relatório agora/);
});

test('relatório semanal: lista de destinatários conta os estagiários em andamento', async () => {
    const { listarDestinatarios, buscarConfiguracao } = require('../src/models/relatorioSemanal');
    assert.deepEqual((await listarDestinatarios()).map((d) => [d.nome, d.quantidade_alunos]), [['Saulo Supervisor', 1]]);
    assert.equal((await buscarConfiguracao()).horario, '08:00');
});

test('painel Estagiários sem funções de gestão; elas ficam no Acompanhamento', async () => {
    // a administradora também orienta a Ana
    await amb.db.exec(`UPDATE professores SET papel_orientador = true, papel_supervisor = true WHERE usuario_id = ${admin};
        UPDATE alunos SET orientador_id = ${admin} WHERE usuario_id = ${ana}`);
    const painel = await (await amb.pedir('/professor/dashboard?f=1&status=em_andamento&status=aguardando_banca&status=encerrado', { como: admin })).text();
    assert.match(painel, /Ana Andrade/);
    assert.doesNotMatch(painel, /Bruno/);
    assert.doesNotMatch(painel, /Davi/);
    // mesma tabela do professor comum, com o papel de cada estudante
    assert.match(painel, /<th>Papel<\/th>/);
    assert.match(painel, />Orientando</);

    // sem excluir, sem arquivar em andamento e sem o aviso de supervisores pendentes
    assert.doesNotMatch(painel, /\/excluir"/);
    assert.doesNotMatch(painel, new RegExp(`/professor/aluno/${ana}/arquivar`));
    assert.doesNotMatch(painel, /Revisar solicitações/);
    // os arquivados do painel são só os próprios, como para qualquer professor
    assert.doesNotMatch(await (await amb.pedir('/professor/dashboard?arquivados=1&f=1', { como: admin })).text(), /Eva Esteves/);

    // no Acompanhamento, administrador e setor de estágios arquivam, desarquivam e excluem
    for (const quem of [admin, servidora]) {
        const ativos = await (await amb.pedir('/professor/acompanhamento', { como: quem })).text();
        assert.match(ativos, new RegExp(`action="/professor/aluno/${ana}/arquivar"`));
        assert.match(ativos, /name="arquivados" value="1"/);
        assert.match(ativos, /Revisar solicitações/);
        assert.doesNotMatch(ativos, /Eva Esteves/);
        const arquivados = await (await amb.pedir('/professor/acompanhamento?arquivados=1', { como: quem })).text();
        assert.match(arquivados, /Estudantes arquivados/);
        assert.match(arquivados, /Eva Esteves/);
        assert.match(arquivados, new RegExp(`action="/professor/aluno/${eva}/desarquivar"`));
        assert.match(arquivados, new RegExp(`action="/professor/aluno/${eva}/excluir"`));
        assert.doesNotMatch(arquivados, /Ana Andrade/);
    }
});
