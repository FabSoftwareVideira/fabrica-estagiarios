// Versão do código em execução: a tag (ex.: v0.1.23) quando o commit tem uma, senão o
// commit curto. Lida dos arquivos do .git (HEAD, refs e packed-refs), sem o programa git:
// - produção e homologação: o Dockerfile roda este arquivo no build e grava versao.json;
// - desenvolvimento: sem o versao.json, lê o .git do projeto.
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');

function ler(caminho) {
    try { return fs.readFileSync(caminho, 'utf8').trim(); } catch { return ''; }
}

// { ref: commit }. Numa tag anotada, a linha "^<sha>" do packed-refs é o commit dela.
function lerRefs(pasta) {
    const refs = {};
    let ultima = null;
    for (const linha of ler(path.join(pasta, 'packed-refs')).split(/\r?\n/)) {
        if (linha.startsWith('^') && ultima) {
            refs[ultima] = linha.slice(1);
        } else if (linha && !linha.startsWith('#')) {
            const [sha, nome] = linha.split(' ');
            ultima = nome;
            refs[nome] = sha;
        }
    }
    const base = path.join(pasta, 'refs');
    const soltas = fs.existsSync(base) ? fs.readdirSync(base, { recursive: true, withFileTypes: true }) : [];
    for (const arquivo of soltas.filter((item) => item.isFile())) {
        const caminho = path.join(arquivo.parentPath, arquivo.name);
        const ref = path.relative(pasta, caminho).split(path.sep).join('/');
        if (!(ref.startsWith('refs/tags/') && refs[ref])) refs[ref] = ler(caminho);
    }
    return refs;
}

function lerGit(pasta) {
    const head = ler(path.join(pasta, 'HEAD'));
    const refs = head ? lerRefs(pasta) : {};
    const commit = (head.startsWith('ref:') ? refs[head.slice(4).trim()] : head) || null;
    const tags = Object.keys(refs).filter((ref) => commit && ref.startsWith('refs/tags/') && refs[ref] === commit)
        .map((ref) => ref.slice('refs/tags/'.length))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); // v0.1.10 depois de v0.1.9
    return { commit, tag: tags.at(-1) || null };
}

function gravar(pastaGit, destino) {
    const dados = { ...lerGit(pastaGit), build: new Date().toISOString() };
    fs.writeFileSync(destino, JSON.stringify(dados));
    return dados;
}

// { commit, tag, build, rotulo }; o rótulo é o que a tela mostra.
function lerVersao(raiz = RAIZ) {
    let dados;
    try { dados = JSON.parse(ler(path.join(raiz, 'versao.json'))); } catch { dados = lerGit(path.join(raiz, '.git')); }
    const { commit = null, tag = null, build = null } = dados;
    return { commit, tag, build, rotulo: tag || (commit ? commit.slice(0, 7) : 'desconhecida') };
}

// não muda enquanto o processo está no ar
const versao = lerVersao();

module.exports = { versao, lerVersao, lerGit, gravar };

// node src/utils/versao.js <pasta .git> <arquivo de saída>
if (require.main === module) console.log(gravar(process.argv[2], process.argv[3]));
