// Tour guiado (Driver.js): abre sozinho uma vez, com os passos do papel de cada
// pessoa, e depois só pelo "Fazer o tour" do menu da conta.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');
const { TOUR_VERSAO, montarTour } = require('../src/utils/tour');

const { admin, servidora, orientadora, externo, externoPendente, ana, carla } = PESSOAS;
let amb;
before(async () => { amb = await criarAmbiente(); });
beforeEach(async () => { await amb.semear(); });
after(async () => { await amb.fechar(); });

// Os dados do tour que a página entrega ao script (null quando ele não abre).
async function tourDa(rota, como) {
    const html = await (await amb.pedir(rota, { como })).text();
    const [, json] = html.match(/<script type="application\/json" id="tour-dados">([\s\S]*?)<\/script>/) || [];
    if (!json) return null;
    assert.match(html, /<script src="\/vendor\/driver\/driver\.js\.iife\.js" defer><\/script>/);
    assert.match(html, /<link rel="stylesheet" href="\/vendor\/driver\/driver\.css">/);
    return JSON.parse(json);
}
const titulos = (tour) => tour.passos.map((p) => p.titulo);

test('abre sozinho no primeiro acesso; terminar ou pular registra e ele não abre mais', async () => {
    const tour = await tourDa('/aluno/dashboard', ana);
    assert.equal(tour.versao, TOUR_VERSAO);
    assert.match(tour.passos[0].titulo, /^Boas-vindas, Ana!$/);
    assert.deepEqual(titulos(tour).slice(1, -1), ['Suas horas', 'Próximo passo', 'Atividades', 'Fichas', 'Avisos', 'Sua conta']);

    const r = await amb.pedir('/conta/tour', { como: ana, corpo: {} });
    assert.equal(r.status, 204);
    assert.equal((await amb.sql('SELECT tour_versao FROM usuarios WHERE id = $1', [ana]))[0].tour_versao, TOUR_VERSAO);
    assert.equal(await tourDa('/aluno/dashboard', ana), null);
    // continua no menu da conta, para rever quando quiser
    const html = await (await amb.pedir('/aluno/dashboard', { como: ana })).text();
    assert.match(html, /href="\/aluno\/dashboard\?tour=1" class="nav-user-item" data-fazer-tour/);
    assert.ok(await tourDa('/aluno/dashboard?tour=1', ana));
});

test('quem já viu a versão atual não vê de novo; uma versão nova volta a abrir', async () => {
    await amb.sql('UPDATE usuarios SET tour_versao = $1 WHERE id = $2', [TOUR_VERSAO, orientadora]);
    assert.equal(await tourDa('/professor/dashboard', orientadora), null);
    await amb.sql('UPDATE usuarios SET tour_versao = $1 WHERE id = $2', [TOUR_VERSAO - 1, orientadora]);
    assert.ok(await tourDa('/professor/dashboard', orientadora));
    // marcar uma versão antiga não desfaz a vista
    await amb.sql('UPDATE usuarios SET tour_versao = $1 WHERE id = $2', [TOUR_VERSAO + 1, orientadora]);
    await amb.pedir('/conta/tour', { como: orientadora, corpo: {} });
    assert.equal((await amb.sql('SELECT tour_versao FROM usuarios WHERE id = $1', [orientadora]))[0].tour_versao, TOUR_VERSAO + 1);
});

test('cada papel só ouve falar do que tem no menu', async () => {
    const daOrientadora = titulos(await tourDa('/professor/dashboard', orientadora));
    assert.ok(daOrientadora.includes('Estagiários') && daOrientadora.includes('Agenda de bancas'));
    assert.ok(!daOrientadora.includes('Acompanhamento'));

    const daServidora = titulos(await tourDa('/professor/acompanhamento', servidora));
    assert.ok(daServidora.includes('Acompanhamento') && daServidora.includes('Inclusão de estágios'));
    const contaDaServidora = (await tourDa('/professor/acompanhamento', servidora)).passos.find((p) => p.titulo === 'Sua conta');
    assert.match(contaDaServidora.texto, /Administração/);

    const daExterna = await tourDa('/professor/dashboard', externo);
    assert.deepEqual(titulos(daExterna).slice(1, -1), ['Supervisionados', 'Avisos', 'Sua conta']);
    assert.doesNotMatch(JSON.stringify(daExterna), /bancas|FAPO|Administração|Assistentes/);

    // sem MCP ligado neste arquivo: ninguém ouve falar dos assistentes de IA
    assert.doesNotMatch(JSON.stringify(await tourDa('/professor/dashboard', admin)), /Assistentes de IA/);
});

test('estudante aguardando aprovação vê o tour curto; supervisor aguardando aprovação não vê', async () => {
    const tour = montarTour({ id: carla, tipo: 'aluno', nome: 'Carla', tourVersao: 0 }, { estudantePendente: true });
    assert.deepEqual(titulos(tour).slice(1, -1), ['Avisos', 'Sua conta']);
    const html = await (await amb.pedir('/supervisor/pendente', { como: externoPendente })).text();
    assert.doesNotMatch(html, /tour-dados/);
    assert.doesNotMatch(html, /data-fazer-tour/);
});

test('com os assistentes de IA ligados, o passo da conta fala deles', () => {
    const tour = montarTour({ id: ana, tipo: 'aluno', nome: 'Ana', tourVersao: 0 }, { assistentes: true });
    assert.match(tour.passos.find((p) => p.titulo === 'Sua conta').texto, /Assistentes de IA/);
});

test('não abre sozinho no fluxo de conectar assistente; o nome vai escapado', () => {
    const user = { id: ana, tipo: 'aluno', nome: '<img src=x onerror=alert(1)> Silva', tourVersao: 0 };
    assert.equal(montarTour(user, { caminho: '/oauth/consentimento' }).automatico, false);
    assert.equal(montarTour(user, { caminho: '/aluno/dashboard' }).automatico, true);
    assert.doesNotMatch(montarTour(user).passos[0].titulo, /<img/);
    // sem a coluna (sessões antigas ou dados de teste): não abre sozinho
    assert.equal(montarTour({ ...user, tourVersao: null }).automatico, false);
});

test('registrar o tour exige login', async () => {
    const r = await amb.pedir('/conta/tour', { corpo: {} });
    assert.notEqual(r.status, 204);
});
