// "Falar a atividade", com um Whisper e um Ollama de mentira.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { criarAmbiente, PESSOAS } = require('./helpers/ambiente');

const { ana, bruno, orientadora } = PESSOAS;
const VARIAVEIS = ['WHISPER_URL', 'OLLAMA_URL'];
const originais = Object.fromEntries(VARIAVEIS.map((nome) => [nome, process.env[nome]]));
const ia = {};
let amb;
let servidor;

before(async () => {
    amb = await criarAmbiente();
    servidor = http.createServer(async (req, res) => {
        const partes = [];
        for await (const parte of req) partes.push(parte);
        const corpo = Buffer.concat(partes).toString('latin1');
        if (req.url.startsWith('/asr')) {
            ia.audio = corpo;
            res.statusCode = ia.falhaWhisper ? 500 : 200;
            return res.end(JSON.stringify({ text: ia.fala }));
        }
        const pedido = JSON.parse(Buffer.from(corpo, 'latin1').toString());
        if (pedido.messages.length) ia.pedido = pedido;
        res.statusCode = ia.falhaOllama ? 500 : 200;
        res.end(JSON.stringify({ message: { content: JSON.stringify(ia.campos) } }));
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => servidor.once('listening', resolve));
});
beforeEach(async () => {
    await amb.semear();
    for (const nome of VARIAVEIS) process.env[nome] = `http://127.0.0.1:${servidor.address().port}/`;
    Object.assign(ia, {
        fala: ' Ontem, das oito ao meio-dia, formatei três computadores. ', falhaWhisper: false, falhaOllama: false, pedido: null,
        campos: { hora_inicio: '08:00', hora_fim: '12:00', descricao: 'Formatação de três computadores.' },
    });
});
after(async () => {
    for (const nome of VARIAVEIS) if (originais[nome] === undefined) delete process.env[nome]; else process.env[nome] = originais[nome];
    servidor.close();
    await amb.fechar();
});

async function falar(como = ana, audio = 'som', tipo = 'audio/webm;codecs=opus') {
    const r = await fetch(`${amb.url}/aluno/nova-atividade/voz`, {
        method: 'POST', redirect: 'manual', headers: { 'x-usuario': String(como), 'content-type': tipo }, body: audio,
    });
    return { status: r.status, dados: r.status < 300 || r.status >= 400 ? await r.json() : null };
}

test('a fala vira campos sugeridos, sem gravar nada', async () => {
    const { status, dados } = await falar();
    assert.equal(status, 200);
    assert.match(ia.audio, /name="audio_file"[^]*som/);
    assert.match(dados.data, /^\d{4}-\d{2}-\d{2}$|^$/); // vazio quando ontem foi domingo
    assert.deepEqual([dados.hora_inicio, dados.hora_fim, dados.descricao], ['08:00', '12:00', 'Formatação de três computadores.']);
    assert.equal(dados.texto, 'Ontem, das oito ao meio-dia, formatei três computadores.');
    assert.equal(ia.pedido.messages[1].content, dados.texto);
    assert.equal((await amb.sql('SELECT 1 FROM atividades WHERE aluno_id = $1', [ana])).length, 0);
});

test('horário que a IA inventou é descartado; o que não deu para entender é avisado', async () => {
    ia.fala = 'Troquei a fonte das três máquinas';
    ia.campos = { hora_inicio: '15:00', hora_fim: '15:30', descricao: 'x'.repeat(100) + ' ' + 'y'.repeat(60) };
    const { dados } = await falar();
    assert.deepEqual([dados.data, dados.hora_inicio, dados.hora_fim, dados.conferir], ['', '', '', []]);
    assert.equal(dados.descricao, `${'x'.repeat(100)}…`);

    ia.fala = 'No domingo, das 5 às 2, colhi uva';
    ia.campos = { hora_inicio: '17:00', hora_fim: '14:00', descricao: 'Colheita de uva.' };
    assert.deepEqual((await falar()).dados.conferir, ['dia', 'horario']);
});

test('sem o Ollama, a fala vira a descrição; sem o Whisper ou sem som, há um aviso', async (t) => {
    t.mock.method(console, 'error', () => {});
    ia.falhaOllama = true;
    ia.fala = 'Colhi uva';
    assert.equal((await falar()).dados.descricao, 'Colhi uva');
    ia.fala = '';
    assert.equal((await falar()).status, 422);
    ia.falhaWhisper = true;
    assert.equal((await falar()).status, 502);
    assert.equal((await falar(ana, '')).status, 400);
    assert.equal((await falar(ana, 'texto', 'text/plain')).status, 400);
});

test('só para estudante com estágio em andamento, com limite por hora', async () => {
    assert.equal((await falar(orientadora)).status, 302);
    assert.equal((await falar(bruno)).status, 302);
    let ultimo;
    for (let i = 0; i < 31; i += 1) ultimo = await falar();
    assert.equal(ultimo.status, 429);
});

test('o botão e o microfone só existem com a IA configurada', async () => {
    const ativa = await amb.pedir('/aluno/nova-atividade', { como: ana });
    assert.match(ativa.headers.get('permissions-policy'), /microphone=\(self\)/);
    assert.match(await ativa.text(), /data-voz hidden/);
    delete process.env.WHISPER_URL;
    const inativa = await amb.pedir('/aluno/nova-atividade', { como: ana });
    assert.doesNotMatch(inativa.headers.get('permissions-policy') || '', /microphone=\(self\)/);
    assert.doesNotMatch(await inativa.text(), /data-voz|voz\.js/);
    assert.equal((await falar()).status, 404);
});
