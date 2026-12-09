// Registro das consultas feitas por assistentes de IA em nome da equipe
// (orientadores, supervisores do IFC, setor de estágios, administração). Só o
// administrador vê: é a prestação de contas do acesso aos dados dos estudantes.
const oauth = require('../../models/mcpOauth');

const NOMES_FERRAMENTAS = {
    meus_estagiarios: 'Lista de estagiários',
    estagio_do_estudante: 'Estágio de um estudante',
    minhas_tarefas: 'Tarefas da pessoa',
    indicadores: 'Indicadores gerais',
};

async function listar(req, res) {
    res.render('professor_consultas_ia', {
        consultas: await oauth.listarConsultas({ limite: 300 }),
        nomesFerramentas: NOMES_FERRAMENTAS,
    });
}

module.exports = { listar };
