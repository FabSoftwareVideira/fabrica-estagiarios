// "Falar a atividade": recebe a gravação e devolve os campos sugeridos.
const express = require('express');
const { vozAtiva, preencherPelaFala } = require('../../services/vozAtividade');

const UMA_HORA = 60 * 60 * 1000;
const GRAVACOES_POR_HORA = 30;
const recentes = new Map(); // estudante → horários das últimas gravações
const emAndamento = new Set();

const lerAudio = express.raw({ type: ['audio/*', 'video/webm', 'video/mp4'], limit: '4mb' });

function exigirVoz(req, res, next) {
    return vozAtiva() ? next() : res.status(404).json({ erro: 'O preenchimento por voz não está ativo.' });
}

// A GPU é dividida com outros sistemas: uma gravação por vez e um teto por hora.
function limitar(req, res, next) {
    const id = req.session.user.id;
    const agora = Date.now();
    for (const [chave, horarios] of recentes) if (agora - horarios.at(-1) > UMA_HORA) recentes.delete(chave);
    const horarios = (recentes.get(id) || []).filter((quando) => agora - quando < UMA_HORA);
    if (emAndamento.has(id) || horarios.length >= GRAVACOES_POR_HORA) {
        return res.status(429).json({ erro: 'Muitas gravações seguidas. Aguarde um pouco ou preencha o formulário.' });
    }
    recentes.set(id, [...horarios, agora]);
    emAndamento.add(id);
    res.once('close', () => emAndamento.delete(id));
    next();
}

async function preencher(req, res) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ erro: 'A gravação chegou vazia. Tente de novo.' });
    try {
        const campos = await preencherPelaFala(req.body, req.headers['content-type'], { escala: req.aluno.horario_trabalho || {} });
        if (!campos.texto) return res.status(422).json({ erro: 'Não ouvimos nada na gravação. Fale mais perto do microfone.' });
        res.json(campos);
    } catch (erro) {
        console.error('[voz] transcrição:', erro.message);
        res.status(502).json({ erro: 'Não foi possível entender a gravação agora. Tente de novo ou preencha o formulário.' });
    }
}

module.exports = { preencher: [exigirVoz, limitar, lerAudio, preencher] };
