// Tela "Como funciona": fluxograma público do estágio, por pessoa.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente } = require('./helpers/ambiente');
const comoFunciona = require('../src/config/comoFunciona');

let amb;
before(async () => { amb = await criarAmbiente(); await amb.semear(); });
after(async () => { await amb.fechar(); });

test('os passos estão ligados entre si e cada pessoa tem o seu caminho', () => {
    assert.deepEqual(comoFunciona.conferir(), []);
    for (const papel of comoFunciona.PAPEIS) {
        assert.ok(comoFunciona.PASSOS.some((p) => p.papel === papel.id), papel.id);
    }
    // todo passo, exceto os de acompanhamento e o último, leva a outro
    const finais = comoFunciona.PASSOS.filter((p) => !(p.depois || []).length).map((p) => p.id);
    assert.deepEqual(finais.sort(), ['orientador-acompanhar', 'setor-acompanhar', 'setor-receber']);
});

test('é pública, mostra o fluxo de cada pessoa e tem link no rodapé', async () => {
    const r = await amb.pedir('/como-funciona');
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /<h1>Como o sistema funciona<\/h1>/);
    for (const papel of comoFunciona.PAPEIS) assert.ok(html.includes(`data-cf-papel="${papel.id}"`), papel.id);
    for (const passo of comoFunciona.PASSOS) {
        assert.ok(html.includes(`id="passo-${passo.id}"`), passo.id);
        assert.ok(html.includes(`data-cf-detalhe="${passo.id}"`), passo.id);
    }
    assert.match(html, /Fora do caminho principal/);
    assert.match(html, /<script src="\/js\/como-funciona.js"><\/script>/);
    assert.match(html, /<footer[^]*href="\/como-funciona"[^]*<\/footer>/);
    // sem login não cria sessão
    assert.equal(r.headers.get('set-cookie'), null);
});
