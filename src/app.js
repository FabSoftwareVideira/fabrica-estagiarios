const express = require('express');
const path = require('path');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { pool } = require('./config/database');
const { attachUser } = require('./middleware/auth');
const { verificarOrigem } = require('./middleware/origem');
const { cabecalhosSeguranca, normalizarCorpo } = require('./middleware/seguranca');
const { icone } = require('./utils/icones');
const { dataParaInput, formatarDataBr } = require('./utils/datas');

const app = express();

const isProd = process.env.APP_ENV === 'production';

// Fora de desenvolvimento o segredo da sessão é obrigatório: subir com o
// valor de exemplo do repositório deixaria os cookies assinados com um
// segredo público.
const SEGREDO_DEV = 'dev-secret-troque-em-producao';
if (process.env.APP_ENV !== 'development'
    && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === SEGREDO_DEV)) {
    throw new Error('Defina SESSION_SECRET com um valor próprio (ou APP_ENV=development para rodar localmente).');
}

// necessário pra cookie "secure" funcionar corretamente atrás de um reverse
// proxy (nginx/traefik) que faz o TLS termination em produção
if (isProd) {
    app.set('trust proxy', 1);
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.locals.icone = icone;
app.locals.dataIso = dataParaInput;
app.locals.dataBr = formatarDataBr;

app.disable('x-powered-by');
app.use(cabecalhosSeguranca({ https: isProd }));

app.use(express.json());
// importação de concedentes: o conteúdo do CSV vem no formulário (até 2 MB)
app.use('/professor/concedentes/importar', express.urlencoded({ extended: false, limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
// cada campo de formulário volta a ser texto simples (ou lista, nas caixas de seleção)
app.use(normalizarCorpo);

// Arquivos estáticos
app.use(express.static(path.join(__dirname, 'public')));

// Sessão persistida no Postgres (mesmo banco da aplicação) em vez do
// MemoryStore padrão do express-session. O MemoryStore some a cada restart
// do container/processo — e como o login com Google depende da sessão
// sobreviver entre "/auth/google" (onde o "state" é salvo) e
// "/auth/google/callback" (onde ele é conferido), qualquer restart/deploy
// bem no meio desse intervalo derruba o "state" e a autenticação falha com
// "tente novamente" — o que casa com o comportamento relatado (falha na
// primeira tentativa, funciona ao tentar de novo).
app.use(session({
    store: new pgSession({ pool, tableName: 'session', createTableIfMissing: true }),
    secret: process.env.SESSION_SECRET || SEGREDO_DEV,
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 1000 * 60 * 60 * 8, // 8h
        sameSite: 'lax',
        secure: isProd,
    },
}));

// toda requisição que altera estado precisa partir da própria aplicação
app.use(verificarOrigem);

app.use(attachUser);

// Routes
app.use('/', require('./routes/index'));
app.use('/', require('./routes/auth'));
app.use('/acesso', require('./routes/acesso'));
app.use('/supervisor', require('./routes/supervisor'));
app.use('/auth/dev', require('./routes/dev-login'));
app.use('/aluno', require('./routes/aluno'));
app.use('/professor', require('./routes/professor'));

// Health check
app.get('/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        // sem versão nem ambiente: o endpoint é público
        res.json({ status: 'ok', db: 'connected' });
    } catch {
        res.status(503).json({ status: 'error', db: 'disconnected' });
    }
});

// 404 - sempre por último
app.use((req, res) => {
    res.status(404).render('404');
});

// Handler de erro genérico (mantém a etapa "sem se preocupar com segurança",
// mas evita que o processo caia e ao menos loga o problema no console)
app.use((err, req, res, next) => {
    console.error('[app] erro não tratado:', err);
    res.status(500).send('Ocorreu um erro inesperado. Tente novamente.');
});

module.exports = app;
