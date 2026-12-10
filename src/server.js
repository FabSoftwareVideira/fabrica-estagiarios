const { conferirOuAvisar } = require('./config/conferirAmbiente');

// Na produção e na homologação, não sobe com variável de ambiente faltando
if (!conferirOuAvisar('server')) process.exit(1);

const app = require('./app');
const { versao } = require('./utils/versao');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`[server] running on port ${PORT}`);
    console.log(`[server] env: ${process.env.APP_ENV || 'development'}`);
    console.log(`[server] version: ${versao.rotulo}`);
});