const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { lerGit, lerVersao, gravar } = require('../src/utils/versao');

const SHA = 'a'.repeat(40);
const OUTRO = 'b'.repeat(40);

function criarRaiz(t, arquivos = {}) {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'versao-'));
    t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
    for (const [nome, texto] of Object.entries(arquivos)) {
        const caminho = path.join(raiz, '.git', nome);
        fs.mkdirSync(path.dirname(caminho), { recursive: true });
        fs.writeFileSync(caminho, `${texto}\n`);
    }
    return raiz;
}

test('versão: commit curto quando o commit não tem tag', (t) => {
    const raiz = criarRaiz(t, { HEAD: 'ref: refs/heads/main', 'refs/heads/main': SHA, 'refs/tags/v1.0.0': OUTRO });
    assert.deepEqual(lerVersao(raiz), { commit: SHA, tag: null, build: null, rotulo: 'aaaaaaa' });
});

test('versão: tag anotada no packed-refs vale pelo commit para onde aponta', (t) => {
    const raiz = criarRaiz(t, {
        HEAD: 'ref: refs/heads/main',
        'packed-refs': `# pack-refs with: peeled\n${SHA} refs/heads/main\n${OUTRO} refs/tags/v1.0.1\n^${SHA}`,
        'refs/tags/v1.0.1': OUTRO,
    });
    assert.deepEqual(lerGit(path.join(raiz, '.git')), { commit: SHA, tag: 'v1.0.1' });
});

test('versão: com duas tags no commit, mostra a maior', (t) => {
    const raiz = criarRaiz(t, { HEAD: SHA, 'refs/tags/v0.1.9': SHA, 'refs/tags/v0.1.10': SHA });
    assert.equal(lerVersao(raiz).rotulo, 'v0.1.10');
});

test('versão: o arquivo gravado no build vale sem o .git; sem nenhum dos dois, fica desconhecida', (t) => {
    const raiz = criarRaiz(t, { HEAD: SHA, 'refs/tags/v2.0.0': SHA });
    gravar(path.join(raiz, '.git'), path.join(raiz, 'versao.json'));
    fs.rmSync(path.join(raiz, '.git'), { recursive: true });
    const v = lerVersao(raiz);
    assert.equal(v.rotulo, 'v2.0.0');
    assert.ok(v.build);
    assert.equal(lerVersao(criarRaiz(t)).rotulo, 'desconhecida');
});
