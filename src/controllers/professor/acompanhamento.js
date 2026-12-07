// Acompanhamento geral: situação de cada estudante e de cada curso.
const usuariosModel = require('../../models/usuarios');
const { CURSOS, ehCurso } = require('../../config/cursos');
const acompanhamentoModel = require('../../models/acompanhamento');

// Dashboard do administrador: situação de cada estudante e de cada curso.
const TAMANHO_PAGINA_ACOMPANHAMENTO = 15;

// ordenação da lista do acompanhamento; empate sempre desfeito pelo nome
const ORDENACOES_ACOMPANHAMENTO = {
    nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR'),
    etapa: (a, b, etapas) => etapas.indexOf(a.etapa) - etapas.indexOf(b.etapa),
    horas: (a, b) => a.percentual - b.percentual,
    pendencias: (a, b) => a.pendencias.length - b.pendencias.length,
};

async function listar(req, res) {
    const { ETAPAS_ACOMPANHAMENTO, formatarHoras } = acompanhamentoModel;
    const ordenar = Object.hasOwn(ORDENACOES_ACOMPANHAMENTO, req.query.ordenar) ? req.query.ordenar : 'nome';
    const filtros = {
        q: typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '',
        curso: ehCurso(req.query.curso) ? req.query.curso : '',
        etapa: ETAPAS_ACOMPANHAMENTO.some((e) => e.chave === req.query.etapa) ? req.query.etapa : '',
        pendencias: req.query.pendencias === '1',
        arquivados: req.query.arquivados === '1',
        ordenar,
        dir: req.query.dir === 'desc' ? 'desc' : 'asc',
    };
    const todos = await acompanhamentoModel.listarEstudantes();
    // os totais consideram os estágios ativos; a lista pode trazer os arquivados
    const lista = filtros.arquivados ? await acompanhamentoModel.listarEstudantes({ arquivados: true }) : todos;
    const termo = filtros.q.toLocaleLowerCase('pt-BR');
    const filtrados = lista.filter((a) => (!termo || a.nome.toLocaleLowerCase('pt-BR').includes(termo) || a.email.toLowerCase().includes(termo))
        && (!filtros.curso || a.curso === filtros.curso)
        && (!filtros.etapa || a.etapa === filtros.etapa)
        && (!filtros.pendencias || a.pendencias.length > 0));

    const chavesEtapas = ETAPAS_ACOMPANHAMENTO.map((e) => e.chave);
    const sinal = filtros.dir === 'desc' ? -1 : 1;
    filtrados.sort((a, b) => sinal * ORDENACOES_ACOMPANHAMENTO[ordenar](a, b, chavesEtapas)
        || a.nome.localeCompare(b.nome, 'pt-BR'));

    const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANHO_PAGINA_ACOMPANHAMENTO));
    let pagina = Number.parseInt(req.query.pagina, 10);
    if (!Number.isInteger(pagina) || pagina < 1) pagina = 1;
    pagina = Math.min(pagina, totalPaginas);
    const inicio = (pagina - 1) * TAMANHO_PAGINA_ACOMPANHAMENTO;

    res.render('professor_acompanhamento', {
        resumo: acompanhamentoModel.resumir(todos),
        solicitacoesPendentes: await usuariosModel.contarSupervisoresPendentes(),
        estudantes: filtrados.slice(inicio, inicio + TAMANHO_PAGINA_ACOMPANHAMENTO),
        paginacao: { pagina, totalPaginas, total: filtrados.length, inicio, tamanho: TAMANHO_PAGINA_ACOMPANHAMENTO },
        filtros,
        etapas: ETAPAS_ACOMPANHAMENTO,
        cursos: CURSOS,
        formatarHoras,
    });
}

module.exports = { listar };
