// Homologação: a mesma aplicação, com HOMOLOGACAO=1 (docker-compose.homologacao.yml).
// E-mails ficam presos no Mailpit, backups importados são anonimizados e uma
// faixa avisa que os dados são de teste.
const emHomologacao = () => process.env.HOMOLOGACAO === '1';

module.exports = { emHomologacao };
