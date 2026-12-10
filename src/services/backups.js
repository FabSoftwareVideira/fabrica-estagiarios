// Backups do banco pela tela de Administração (só administrador): lista, gera
// um backup manual, baixa, exclui e restaura.
//
// Usa a mesma pasta e o mesmo formato do container de backup (deploy/backup):
// arquivos "estagiarios_<rótulo>_<AAAA-MM-DD_HHMMSS>.dump" (pg_dump -Fc) com o
// SHA-256 ao lado. Assim os backups diários do container aparecem aqui, e os
// feitos aqui podem ser restaurados também pelo terminal (restaurar.sh).
//
// A restauração faz as mesmas conferências do restaurar.sh antes de tocar no
// banco (SHA-256, pg_restore consegue ler, tem as tabelas deste sistema e vira
// SQL sem erro), guarda um backup "antes-da-restauracao", recria o banco numa
// única transação, mantém as sessões abertas e aplica as migrações pendentes.
//
// Na homologação, também recebe o arquivo baixado da produção. Toda restauração
// de lá troca os dados pessoais (services/anonimizacao) e, no fim, apaga o arquivo
// importado, que ainda tem os dados reais.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { pool } = require('../config/database');
const { emHomologacao } = require('../config/ambiente');
const { sqlAnonimizacao } = require('./anonimizacao');

const NOME_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.dump$/;
const NOME_DO_SISTEMA = /^estagiarios_([a-z0-9-]+)_(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})\.dump$/;
const ROTULOS = { diario: 'Automático (diário)', manual: 'Manual', 'antes-da-restauracao': 'Antes de restaurar', 'antes-da-migracao': 'Antes de atualizar o banco' };
const IMPORTADO = /^importado_/;
const LIMITE_IMPORTACAO = 1024 * 1024 * 1024;
const TEMPO_LIMITE_MS = 10 * 60 * 1000;

function erro(mensagem, codigo) {
    return Object.assign(new Error(mensagem), { codigo });
}

const pasta = () => process.env.BACKUP_DIR || '';

function ambienteDoBanco() {
    return {
        ...process.env,
        PGHOST: process.env.POSTGRES_HOST || 'localhost',
        PGPORT: String(process.env.POSTGRES_PORT || 5432),
        PGUSER: process.env.POSTGRES_USER || '',
        PGPASSWORD: process.env.POSTGRES_PASSWORD || '',
        PGDATABASE: process.env.POSTGRES_DB || '',
    };
}

// Roda pg_dump/pg_restore/psql com a senha no ambiente (nunca na linha de
// comando). Devolve a saída padrão; rejeita com a mensagem de erro do programa.
function executarPadrao(programa, argumentos) {
    return new Promise((resolve, reject) => {
        let filho;
        try {
            filho = spawn(programa, argumentos, { env: ambienteDoBanco(), stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            return reject(e);
        }
        const saida = []; const erros = [];
        const relogio = setTimeout(() => filho.kill('SIGKILL'), TEMPO_LIMITE_MS);
        filho.stdout.on('data', (d) => saida.push(d));
        filho.stderr.on('data', (d) => erros.push(d));
        filho.on('error', (e) => {
            clearTimeout(relogio);
            reject(e.code === 'ENOENT' ? erro(`${programa} não está instalado no servidor do sistema.`, 'sem_ferramenta') : e);
        });
        filho.on('close', (codigo) => {
            clearTimeout(relogio);
            if (codigo === 0) return resolve(Buffer.concat(saida).toString('utf8'));
            const detalhe = Buffer.concat(erros).toString('utf8').trim().split('\n').slice(-3).join(' ');
            reject(erro(`${programa} falhou${detalhe ? `: ${detalhe}` : ''}`, 'falha_programa'));
        });
    });
}

let executar = executarPadrao;
// Permite trocar os programas do PostgreSQL nos testes.
function usarExecutor(fn) { executar = fn || executarPadrao; }

let emAndamento = null; // 'backup' | 'restauracao'
const ocupado = () => emAndamento;

async function exclusivo(tipo, tarefa) {
    if (emAndamento) throw erro('Já há um backup ou uma restauração em andamento. Tente de novo em instantes.', 'ocupado');
    emAndamento = tipo;
    try {
        return await tarefa();
    } finally {
        emAndamento = null;
    }
}

function exigirPasta() {
    const dir = pasta();
    if (!dir) throw erro('A pasta de backups não está configurada (BACKUP_DIR).', 'sem_pasta');
    try {
        fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
    } catch {
        throw erro(`Sem acesso de leitura e escrita à pasta de backups (${dir}).`, 'sem_pasta');
    }
    return dir;
}

// Caminho do backup, só para nomes válidos de arquivos que existem na pasta.
function caminho(nome) {
    const dir = pasta();
    if (!dir || typeof nome !== 'string' || !NOME_VALIDO.test(nome)) return null;
    const arquivo = path.join(dir, nome);
    if (path.dirname(arquivo) !== path.resolve(dir) && path.dirname(arquivo) !== dir) return null;
    try {
        return fs.statSync(arquivo).isFile() ? arquivo : null;
    } catch {
        return null;
    }
}

function descrever(dir, nome) {
    let info;
    try {
        info = fs.statSync(path.join(dir, nome));
    } catch {
        return null;
    }
    if (!info.isFile()) return null;
    const partes = NOME_DO_SISTEMA.exec(nome);
    // data do nome (horário de Brasília); arquivos trazidos de fora usam a data do arquivo
    const quando = partes
        ? `${partes[2]}-${partes[3]}-${partes[4]}T${partes[5]}:${partes[6]}:${partes[7]}-03:00`
        : info.mtime.toISOString();
    return {
        nome,
        origem: partes ? partes[1] : 'externo',
        rotulo: partes ? (ROTULOS[partes[1]] || partes[1]) : 'Trazido de fora',
        quando: new Date(quando),
        bytes: info.size,
        tamanho: formatarTamanho(info.size),
        comSha256: fs.existsSync(path.join(dir, `${nome}.sha256`)),
    };
}

function listar() {
    const dir = pasta();
    if (!dir) return [];
    let nomes;
    try {
        nomes = fs.readdirSync(dir);
    } catch {
        return [];
    }
    return nomes.filter((n) => NOME_VALIDO.test(n))
        .map((n) => descrever(dir, n)).filter(Boolean)
        .sort((a, b) => b.quando - a.quando || b.nome.localeCompare(a.nome));
}

function situacaoDaPasta() {
    const dir = pasta();
    if (!dir) return { ok: false, motivo: 'A pasta de backups não está configurada (BACKUP_DIR).' };
    try {
        fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
        return { ok: true, dir };
    } catch {
        return { ok: false, motivo: `Sem acesso de leitura e escrita à pasta de backups (${dir}).` };
    }
}

function agoraEmBrasilia() {
    // Brasília é UTC-3 o ano todo desde 2019 (mesma conta do backup.sh)
    const d = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    return `${d.slice(0, 10)}_${d.slice(11, 13)}${d.slice(14, 16)}${d.slice(17, 19)}`;
}

async function sha256De(arquivo) {
    const hash = crypto.createHash('sha256');
    await new Promise((resolve, reject) => {
        fs.createReadStream(arquivo).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject);
    });
    return hash.digest('hex');
}

// Gera o backup agora (fora do lock; quem chama cuida da exclusividade).
async function gerar(rotulo) {
    const dir = exigirPasta();
    let nome = `estagiarios_${rotulo}_${agoraEmBrasilia()}.dump`;
    for (let n = 2; fs.existsSync(path.join(dir, nome)); n += 1) nome = nome.replace(/(-\d+)?\.dump$/, `-${n}.dump`);
    const arquivo = path.join(dir, nome);
    const parcial = `${arquivo}.parcial`;
    try {
        await executar('pg_dump', ['--format=custom', '--compress=6', '--no-owner', '--no-privileges', `--file=${parcial}`]);
        // um arquivo que o pg_restore não consegue ler não serve como backup
        await executar('pg_restore', ['--list', parcial]);
        fs.renameSync(parcial, arquivo);
    } catch (e) {
        fs.rmSync(parcial, { force: true });
        throw e;
    }
    fs.writeFileSync(`${arquivo}.sha256`, `${await sha256De(arquivo)}  ${nome}\n`);
    return descrever(dir, nome);
}

function criar() {
    return exclusivo('backup', () => gerar('manual'));
}

// No deploy, antes de aplicar migrações pendentes (scripts/runMigrations.js).
function antesDaMigracao() {
    return exclusivo('backup', () => gerar('antes-da-migracao'));
}

// Grava o arquivo enviado pela tela, sem carregá-lo na memória, e confere se é um
// backup que o pg_restore lê. A restauração faz as demais conferências.
function importar(entrada, { limite = LIMITE_IMPORTACAO } = {}) {
    return exclusivo('backup', async () => {
        const dir = exigirPasta();
        const nome = `importado_${agoraEmBrasilia()}.dump`;
        const arquivo = path.join(dir, nome);
        const parcial = `${arquivo}.parcial`;
        let total = 0;
        // aberto já aqui (síncrono): se o envio falhar logo no começo, o arquivo existe
        // e é apagado abaixo, em vez de ser criado depois pela abertura assíncrona
        const destino = fs.createWriteStream(null, { fd: fs.openSync(parcial, 'w', 0o660) });
        try {
            await pipeline(entrada, async function* contar(partes) {
                for await (const parte of partes) {
                    total += parte.length;
                    if (total > limite) throw erro(`O arquivo passa de ${formatarTamanho(limite)}.`, 'invalido');
                    yield parte;
                }
            }, destino);
            if (!total) throw erro('O arquivo está vazio (0 bytes).', 'invalido');
            await executar('pg_restore', ['--list', parcial]).catch((e) => {
                throw e.codigo === 'sem_ferramenta' ? e : erro('Este arquivo não é um backup .dump válido.', 'invalido');
            });
            fs.renameSync(parcial, arquivo);
        } catch (e) {
            // espera o arquivo fechar antes de apagar (no Windows, aberto não se apaga).
            // Só o 'close': o stream destruído com erro também emite 'error'.
            if (!destino.closed) await new Promise((fechou) => destino.once('close', fechou));
            fs.rmSync(parcial, { force: true });
            throw e;
        }
        return descrever(dir, nome);
    });
}

function excluir(nome) {
    if (emAndamento) throw erro('Há um backup ou uma restauração em andamento. Tente de novo em instantes.', 'ocupado');
    const arquivo = caminho(nome);
    if (!arquivo) return false;
    fs.rmSync(arquivo);
    fs.rmSync(`${arquivo}.sha256`, { force: true });
    return true;
}

// Confere o arquivo e devolve o SQL que recria o banco (num arquivo temporário).
async function prepararRestauracao(arquivo) {
    const info = fs.statSync(arquivo);
    if (!info.size) throw erro('O arquivo está vazio (0 bytes).', 'invalido');
    if (fs.existsSync(`${arquivo}.sha256`)) {
        const esperado = fs.readFileSync(`${arquivo}.sha256`, 'utf8').trim().split(/\s+/)[0];
        if (esperado !== await sha256De(arquivo)) throw erro('O SHA-256 não confere: o arquivo está corrompido.', 'invalido');
    }
    let indice;
    try {
        indice = await executar('pg_restore', ['--list', arquivo]);
    } catch (e) {
        if (e.codigo === 'sem_ferramenta') throw e;
        throw erro('O pg_restore não consegue ler este arquivo.', 'invalido');
    }
    for (const tabela of ['usuarios', 'alunos']) {
        if (!new RegExp(` TABLE (public )?${tabela}( |$)`, 'm').test(indice)) {
            throw erro(`O arquivo não tem a tabela "${tabela}": não parece ser um backup deste sistema.`, 'invalido');
        }
    }
    const temporario = fs.mkdtempSync(path.join(os.tmpdir(), 'restauracao-'));
    const sql = path.join(temporario, 'banco.sql');
    try {
        await executar('pg_restore', ['--no-owner', '--no-privileges', `--file=${sql}`, arquivo]);
    } catch (e) {
        fs.rmSync(temporario, { recursive: true, force: true });
        if (e.codigo === 'sem_ferramenta') throw e;
        throw erro('Não foi possível converter o arquivo para SQL.', 'invalido');
    }
    // o schema public é recriado antes, numa única transação com o conteúdo
    const conteudo = fs.readFileSync(sql, 'utf8').split('\n').filter((l) => l.trim() !== 'CREATE SCHEMA public;').join('\n');
    fs.writeFileSync(sql, ['SET client_min_messages TO warning;', 'DROP SCHEMA IF EXISTS public CASCADE;', 'CREATE SCHEMA public;', conteudo,
        ...(emHomologacao() ? [sqlAnonimizacao()] : [])].join('\n'));
    return { sql, temporario };
}

async function guardarSessoes() {
    try {
        const { rows } = await pool.query('SELECT sid, sess, expire FROM "session" WHERE expire > NOW()');
        return rows;
    } catch {
        return [];
    }
}

async function mesmaPessoa({ id, email }) {
    const { rows } = await pool.query('SELECT 1 FROM usuarios WHERE id = $1 AND LOWER(email) = LOWER($2)', [id, email || '']);
    return rows.length > 0;
}

// Devolve só as sessões de quem é a mesma pessoa no banco restaurado (id e e-mail):
// um id igual pode ser de outra conta. As que vieram no backup são descartadas.
async function devolverSessoes(sessoes) {
    await pool.query(`CREATE TABLE IF NOT EXISTS "session" (
        "sid" varchar NOT NULL COLLATE "default" PRIMARY KEY, "sess" json NOT NULL, "expire" timestamp(6) NOT NULL)`);
    await pool.query('CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire")');
    await pool.query('DELETE FROM "session"');
    for (const s of sessoes) {
        const { user } = typeof s.sess === 'string' ? JSON.parse(s.sess) : s.sess;
        if (user && !await mesmaPessoa(user)) continue;
        await pool.query(`INSERT INTO "session" (sid, sess, expire) VALUES ($1, $2, $3)
            ON CONFLICT (sid) DO UPDATE SET sess = EXCLUDED.sess, expire = EXCLUDED.expire`,
        [s.sid, typeof s.sess === 'string' ? s.sess : JSON.stringify(s.sess), s.expire]);
    }
}

function restaurar(nome, { aplicarMigracoes } = {}) {
    return exclusivo('restauracao', async () => {
        exigirPasta();
        const arquivo = caminho(nome);
        if (!arquivo) throw erro('Backup não encontrado.', 'inexistente');
        const { sql, temporario } = await prepararRestauracao(arquivo);
        try {
            // o estado atual fica guardado para desfazer
            const anterior = await gerar('antes-da-restauracao');
            const sessoes = await guardarSessoes();
            await pool.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()')
                .catch(() => {});
            try {
                await executar('psql', ['-v', 'ON_ERROR_STOP=1', '--single-transaction', '-q', '-o', os.devNull, '-f', sql]);
            } catch (e) {
                if (e.codigo === 'sem_ferramenta') throw e;
                throw erro('A restauração falhou e foi desfeita: o banco não foi alterado.', 'falhou');
            }
            await devolverSessoes(sessoes);
            if (aplicarMigracoes) await aplicarMigracoes();
            const { rows } = await pool.query('SELECT (SELECT COUNT(*) FROM usuarios)::int AS usuarios, (SELECT COUNT(*) FROM alunos)::int AS estagiarios');
            if (emHomologacao() && IMPORTADO.test(nome)) fs.rmSync(arquivo, { force: true });
            return { ...rows[0], anterior: anterior.nome };
        } finally {
            fs.rmSync(temporario, { recursive: true, force: true });
        }
    });
}

function formatarTamanho(bytes) {
    let valor = Number(bytes);
    for (const unidade of ['B', 'KB', 'MB', 'GB']) {
        if (valor < 1024 || unidade === 'GB') return unidade === 'B' ? `${valor} B` : `${valor.toFixed(1).replace('.', ',')} ${unidade}`;
        valor /= 1024;
    }
    return `${bytes} B`;
}

module.exports = { mesmaPessoa, listar, criar, antesDaMigracao, importar, excluir, restaurar, caminho, situacaoDaPasta, ocupado, usarExecutor, ROTULOS };
