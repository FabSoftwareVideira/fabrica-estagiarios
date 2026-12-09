// Apoio aos testes no navegador: refazer os dados, consultar o banco e entrar como
// alguém (o servidor de teste aceita o cabeçalho x-usuario, como os de integração).
const { test: base, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const CONTROLE = 'http://127.0.0.1:4101';
// mesmas pessoas de tests/helpers/ambiente.js
const PESSOAS = {
    admin: 10, servidora: 11, orientadora: 12, supervisor: 13, externo: 14,
    ana: 201, bruno: 202, carla: 203, davi: 204,
};

async function semear(request, opcoes = {}) {
    const r = await request.post(`${CONTROLE}/semear`, { data: opcoes });
    expect(r.ok()).toBeTruthy();
}

async function sql(request, texto, params = []) {
    const r = await request.post(`${CONTROLE}/sql`, { data: { texto, params } });
    expect(r.ok(), await r.text()).toBeTruthy();
    return r.json();
}

const entrarComo = (context, pessoa) => context.setExtraHTTPHeaders({ 'x-usuario': String(pessoa) });

// WCAG 2.1 A e AA, como pede a acessibilidade dos sistemas públicos (eMAG)
const analisarAcessibilidade = (page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

// Resumo legível das violações, para a mensagem do teste
const resumir = (violacoes) => violacoes.map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.slice(0, 3).map((n) => `   ${n.target.join(' ')}`).join('\n')}`).join('\n');

const test = base.extend({});
test.beforeEach(async ({ request }) => { await semear(request); });

module.exports = { test, expect, PESSOAS, semear, sql, entrarComo, analisarAcessibilidade, resumir };
