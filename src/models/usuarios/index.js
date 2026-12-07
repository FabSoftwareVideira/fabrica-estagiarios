// Contas de usuário. As consultas ficam separadas por assunto.
module.exports = {
    ...require('./acesso'),
    ...require('./listagem'),
    ...require('./gestao'),
};
