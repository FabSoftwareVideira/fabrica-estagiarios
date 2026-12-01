// Dados do estágio que o sistema já conhece, para o estudante não digitar de
// novo no relatório escrito: identificação, período, horas validadas e uma
// sugestão de atividades montada com os registros do diário (agrupados por mês).
const { pool } = require('../config/database');
const { listarPorAluno } = require('../models/atividades');
const { dataParaInput, formatarDataBr } = require('../utils/datas');
const { LIMITES } = require('../config/relatorio');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const horasTexto = (h) => String(Math.round(Number(h) * 100) / 100).replace('.', ',');

// Registros validados que contam para o estágio atual, do mais antigo ao mais recente.
function registrosValidados(atividades) {
    return (atividades || [])
        .filter((a) => a.status_validacao === 'validada' && a.contabilizar !== false)
        .map((a) => ({ data: dataParaInput(a.data), horas: Number(a.horas) || 0, descricao: String(a.descricao || '').trim() }))
        .filter((a) => a.data)
        .sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : 0));
}

// Uma atividade sugerida por mês: período, soma das horas e os registros do
// diário como ponto de partida da descrição. Nome e objetivo ficam com o estudante.
function atividadesPorMes(registros) {
    const meses = new Map();
    registros.forEach((r) => {
        const chave = r.data.slice(0, 7);
        if (!meses.has(chave)) meses.set(chave, []);
        meses.get(chave).push(r);
    });
    return Array.from(meses.entries()).slice(0, LIMITES.atividades).map(([chave, itens]) => {
        const [ano, mes] = chave.split('-').map(Number);
        let descricao = itens.map((r) => `${formatarDataBr(r.data).slice(0, 5)}: ${r.descricao}`).join('\n');
        const max = LIMITES.atividade.descricao;
        if (descricao.length > max) descricao = `${descricao.slice(0, max - 1)}…`;
        const horas = itens.reduce((soma, r) => soma + r.horas, 0);
        return {
            rotulo: `${MESES[mes - 1]}/${ano}`,
            nome: '', setor: '', objetivo: '',
            inicio: itens[0].data,
            fim: itens[itens.length - 1].data,
            horas: horas ? String(Math.round(horas * 100) / 100) : '',
            descricao,
        };
    });
}

async function contextoDoEstagio(aluno) {
    const [atividades, supervisor] = await Promise.all([
        listarPorAluno(aluno.usuario_id),
        aluno.supervisor_id
            ? pool.query('SELECT empresa_externa, funcao_externa FROM professores WHERE usuario_id = $1', [aluno.supervisor_id]).then((r) => r.rows[0] || {})
            : {},
    ]);
    const registros = registrosValidados(atividades);
    const horasValidadas = registros.reduce((soma, r) => soma + r.horas, 0);
    const inicio = registros.length ? registros[0].data : '';
    const fim = registros.length ? registros[registros.length - 1].data : '';
    return {
        registros,
        inicio,
        fim,
        periodo: inicio ? `${formatarDataBr(inicio)} a ${formatarDataBr(fim)}` : '',
        horasValidadas,
        horasValidadasTexto: horasTexto(horasValidadas),
        supervisorFuncao: supervisor.funcao_externa || '',
        atividadesSugeridas: atividadesPorMes(registros),
    };
}

// Completa as partes ainda vazias do rascunho com o que o sistema sugere.
// Devolve os dados e as partes que vieram da sugestão (para a tela avisar).
function completarComSugestoes(dados, contexto) {
    const completo = { area: '', empresa: {}, atividades: [], finais: {}, ...(dados || {}) };
    completo.empresa = { ...(completo.empresa || {}) };
    const sugeridas = [];
    if (!completo.atividades.length && contexto.atividadesSugeridas.length) {
        completo.atividades = contexto.atividadesSugeridas.map((a) => ({ ...a, setor: completo.area || '' }));
        sugeridas.push('atividades');
    }
    if (!completo.empresa.setores && completo.area) {
        completo.empresa.setores = completo.area;
        sugeridas.push('empresa');
    }
    return { dados: completo, sugeridas };
}

module.exports = { contextoDoEstagio, completarComSugestoes, registrosValidados, atividadesPorMes };
