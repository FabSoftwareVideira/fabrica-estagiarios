const express = require('express');
const path = require('path');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { pool } = require('./config/database');
const { attachUser } = require('./middleware/auth');
const { verificarOrigem } = require('./middleware/origem');
const { cabecalhosSeguranca, normalizarCorpo, lerJson, lerFormulario, tratarErro } = require('./middleware/seguranca');
const { icone } = require('./utils/icones');
const { dataParaInput, formatarDataBr } = require('./utils/datas');
const { configuracaoMcp } = require('./mcp/config');
const rotasMcp = require('./mcp/rotas');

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
const { atributosNota, notaNoCampo } = require('./utils/nota');
app.locals.atributosNota = atributosNota;
app.locals.notaNoCampo = notaNoCampo;

app.disable('x-powered-by');
app.use(cabecalhosSeguranca({ https: isProd }));

// Assistentes de IA (MCP + OAuth), ligado por MCP_HABILITADO. As chamadas vêm dos
// servidores do ChatGPT/Claude, sem cookie nem página de origem: ficam antes dos
// leitores de corpo, da sessão e da verificação de origem. Ver docs/mcp.md.
const mcp = configuracaoMcp();
app.locals.mcpHabilitado = Boolean(mcp);
app.locals.mcpEquipeHabilitado = require('./mcp/config').mcpEquipeHabilitado();
app.locals.mcpPodeConectar = mcp ? (user) => Boolean(require('./mcp/config').escopoDoUsuario(user)) : null;
app.locals.mcpConexao = mcp ? require('./mcp/config').linksDeConexao(mcp.recurso) : null;
if (mcp) app.use(rotasMcp.rotasProtocolo(mcp));

app.use(lerJson);
app.use(lerFormulario);
// cada campo de formulário volta a ser texto simples (ou lista, nas caixas de seleção)
app.use(normalizarCorpo);

// Arquivos estáticos
app.use(express.static(path.join(__dirname, 'public')));
// Driver.js (tour guiado), servida do próprio domínio: nada vem de CDN e a CSP não muda
app.use('/vendor/driver', express.static(path.join(__dirname, '..', 'node_modules', 'driver.js', 'dist'), { index: false }));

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
if (mcp) app.use(rotasMcp.rotasTelas(mcp, { entrarComGoogle: require('./controllers/conta/google').entrarPara }));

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

app.use(tratarErro);

module.exports = app;
