// Tela Fichas: uma linha por estudante e uma célula por documento (FAC, FAA,
// relatório, FAPO, ata e registro no SIPAC). Cada célula diz se é a vez do
// professor (fazer), se está com outra pessoa (aguardando), se está pronta
// (pronto) ou se ainda não chegou a hora (nada). As regras são as mesmas das
// pendências do painel (src/utils/pendenciasProfessor.js); as linhas vêm de
// src/models/pendenciasProfessor.js.
const { formatarDataBr } = require('./datas');
const { RESULTADOS } = require('./ata');
const { jaChegou } = require('./pendenciasProfessor');

const DOCUMENTOS = [
    { chave: 'fac', titulo: 'FAC', descricao: 'Avaliação do supervisor' },
    { chave: 'faa', titulo: 'FAA', descricao: 'Autoavaliação do estudante' },
    { chave: 'relatorio', titulo: 'Relatório', descricao: 'Relatório de estágio' },
    { chave: 'fapo', titulo: 'FAPO', descricao: 'Avaliação do orientador' },
    { chave: 'ata', titulo: 'Ata', descricao: 'Ata da banca' },
    { chave: 'sipac', titulo: 'SIPAC', descricao: 'Ata publicada no SIPAC, com a banca como assinante' },
];

const celula = (estado, rotulo, href = null) => ({ estado, rotulo, href });
const NADA = celula('nada', '—');

// Células de um estudante para quem o vê na tela (professorId).
function celulasDoEstudante(e, professorId, hoje = new Date()) {
    const base = `/professor/aluno/${e.usuario_id}`;
    const ehOrientador = Number(e.orientador_id) === Number(professorId);
    const ehSupervisor = Number(e.supervisor_id) === Number(professorId);
    const encerrado = Boolean(e.encerrado_em);
    const horasCumpridas = e.status === 'concluido';
    const emAberto = horasCumpridas && !encerrado;
    const bancaAtiva = e.banca_situacao && e.banca_situacao !== 'cancelada';

    let fac = NADA;
    if (e.tem_fac) fac = ehSupervisor && !encerrado ? celula('pronto', 'Editar', `${base}/fac`) : celula('pronto', 'PDF', `${base}/fac/pdf`);
    else if (emAberto) fac = ehSupervisor ? celula('fazer', 'Preencher', `${base}/fac`) : celula('aguardando', 'Com o supervisor');

    let faa = NADA;
    if (e.tem_faa) faa = celula('pronto', 'PDF', `${base}/faa/pdf`);
    else if (emAberto) faa = celula('aguardando', 'Com o estudante');

    let relatorio = NADA;
    if (e.relatorio_situacao === 'aprovado') relatorio = celula('pronto', 'Aprovado', `${base}/relatorio`);
    else if (e.relatorio_situacao === 'enviado' && !encerrado) relatorio = celula('fazer', 'Avaliar', `${base}/relatorio`);
    else if (emAberto) relatorio = celula('aguardando', e.relatorio_situacao === 'devolvido' ? 'Devolvido' : 'Com o estudante');

    let fapo = NADA;
    if (e.tem_fapo) fapo = encerrado ? celula('pronto', 'PDF', `${base}/fapo/pdf`) : celula('pronto', 'Editar', `${base}/fapo`);
    else if (emAberto) fapo = celula('fazer', 'Preencher', `${base}/fapo`);

    let ata = NADA;
    if (encerrado) ata = celula('pronto', 'PDF', `${base}/fare/pdf`);
    else if (emAberto && (e.banca_situacao === 'realizada' || (bancaAtiva && jaChegou(e.banca_data, hoje)))) {
        ata = celula('fazer', e.tem_fare ? 'Continuar' : 'Preencher', `${base}/fare`);
    } else if (emAberto && bancaAtiva) ata = celula('aguardando', `Banca em ${formatarDataBr(e.banca_data)}`, `${base}/banca`);
    else if (emAberto && e.relatorio_situacao === 'aprovado') ata = celula('fazer', 'Agendar banca', `${base}/banca`);

    let sipac = NADA;
    if (encerrado && e.ata_sipac_em) sipac = celula('pronto', `Recebida em ${formatarDataBr(e.ata_sipac_em)}`);
    else if (encerrado && e.ata_publicada_em) sipac = celula('aguardando', 'Com o setor', `${base}#ata-sipac`);
    else if (encerrado) sipac = celula('fazer', 'Publicar', `${base}#ata-sipac`);

    // só o orientador acompanha as fichas do orientando além da FAC
    if (!ehOrientador) return { fac };
    return { fac, faa, relatorio, fapo, ata, sipac };
}

const anoDe = (data) => new Date(data).getFullYear();

// estudantes: linhas de listarSituacoes. Separa os recortes da tela.
function montarFichas({ estudantes, professorId, hoje = new Date(), ano = null }) {
    const linha = (e) => ({
        ...e,
        celulas: celulasDoEstudante(e, professorId, hoje),
        resultadoTexto: e.resultado ? RESULTADOS[e.resultado] || e.resultado : null,
    });
    const orientandos = estudantes.filter((e) => Number(e.orientador_id) === Number(professorId));
    const encerradosTodos = orientandos.filter((e) => e.encerrado_em);
    const anos = [...new Set(encerradosTodos.map((e) => anoDe(e.encerrado_em)))].sort((a, b) => b - a);
    const anoValido = anos.includes(Number(ano)) ? Number(ano) : null;
    return {
        cumpridas: orientandos.filter((e) => e.status === 'concluido' && !e.encerrado_em).map(linha),
        encerrados: encerradosTodos
            .filter((e) => !anoValido || anoDe(e.encerrado_em) === anoValido)
            .sort((a, b) => new Date(b.encerrado_em) - new Date(a.encerrado_em))
            .map(linha),
        supervisionados: estudantes.filter((e) => Number(e.supervisor_id) === Number(professorId)).map(linha),
        anos,
        ano: anoValido,
        totalEncerrados: encerradosTodos.length,
    };
}

module.exports = { DOCUMENTOS, celulasDoEstudante, montarFichas };
