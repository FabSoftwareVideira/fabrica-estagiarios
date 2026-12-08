// Cabeçalhos de segurança e saneamento do corpo das requisições.
const express = require('express');

// As páginas usam alguns <script> e style="" em linha, por isso 'unsafe-inline';
// todo o resto (scripts, estilos, imagens, formulários, molduras) fica restrito
// à própria aplicação.
const CSP = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join('; ');

const { emHomologacao } = require('../config/ambiente');

function cabecalhosSeguranca({ https = false } = {}) {
    return (req, res, next) => {
        res.setHeader('Content-Security-Policy', CSP);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        if (emHomologacao()) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        next();
    };
}

// A importação de concedentes manda o CSV no formulário (até 2 MB). Esse corpo só
// é lido na rota, depois de conferido o acesso; os demais seguem o limite padrão.
const ROTA_CORPO_GRANDE = /^\/professor\/concedentes\/importar(\/|$)/i;
const formularioPadrao = express.urlencoded({ extended: true });
function lerFormulario(req, res, next) {
    return ROTA_CORPO_GRANDE.test(req.path) ? next() : formularioPadrao(req, res, next);
}
// O que vai para o Mailpit (homologação) segue como chegou, sem ser lido aqui.
const ROTA_MAILPIT = /^\/professor\/administracao\/mailpit(\/|$)/i;
const jsonPadrao = express.json();
function lerJson(req, res, next) {
    return ROTA_MAILPIT.test(req.path) ? next() : jsonPadrao(req, res, next);
}

const lerFormularioGrande = [express.urlencoded({ extended: false, limit: '2mb' }), normalizarCorpo];

// Campos de formulário que chegam mesmo como lista (caixas de seleção).
const CAMPOS_EM_LISTA = ['dias_trabalho', 'papeis', 'ativos',
    'atividade_nome', 'atividade_setor', 'atividade_inicio', 'atividade_fim', 'atividade_horas', 'atividade_objetivo', 'atividade_descricao'];

// Os formulários só enviam textos. Um corpo forjado com campo repetido ou
// aninhado (nome[]=a, nome[x]=b) chegaria como lista ou objeto e derrubaria a
// rota com erro 500; aqui cada campo volta a ser um texto simples.
function normalizarCorpo(req, res, next) {
    const corpo = req.body;
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
        req.body = {};
        return next();
    }
    for (const [campo, valor] of Object.entries(corpo)) {
        if (typeof valor === 'string') continue;
        if (Array.isArray(valor)) {
            const textos = valor.filter((item) => typeof item === 'string');
            if (CAMPOS_EM_LISTA.includes(campo)) corpo[campo] = textos;
            else if (textos.length) corpo[campo] = textos[textos.length - 1];
            else delete corpo[campo];
        } else {
            delete corpo[campo];
        }
    }
    next();
}

// Último tratador: erro do cliente (corpo grande demais, URL malformada) responde
// com o próprio código; o resto é erro do sistema, sem detalhes na resposta.
// eslint-disable-next-line no-unused-vars
function tratarErro(err, req, res, next) {
    if (res.headersSent) return next(err);
    const status = Number(err.status || err.statusCode);
    if (status >= 400 && status < 500) {
        return res.status(status).send(status === 413
            ? 'O conteúdo enviado passa do tamanho permitido.'
            : 'Não foi possível entender a requisição. Volte e tente novamente.');
    }
    console.error('[app] erro não tratado:', err);
    return res.status(500).send('Ocorreu um erro inesperado. Tente novamente.');
}

module.exports = { lerJson, cabecalhosSeguranca, normalizarCorpo, lerFormulario, lerFormularioGrande, tratarErro, CSP };
