// Relatório descritivo de estágio (modelo do Curso Técnico em Informática).
// Todos os cursos enviam o PDF do modelo do próprio curso; os cursos listados
// em CURSOS_RELATORIO_ESCRITO também podem escrever o relatório no sistema.
const CURSOS_RELATORIO_ESCRITO = ['Curso Técnico em Informática Integrado ao Ensino Médio'];

const SITUACOES_RELATORIO = {
    rascunho: { rotulo: 'Rascunho', classe: 'status-waiting' },
    enviado: { rotulo: 'Aguardando o orientador', classe: 'status-banca' },
    aprovado: { rotulo: 'Aprovado', classe: 'status-completed' },
    devolvido: { rotulo: 'Devolvido para ajustes', classe: 'status-desligado' },
};

// 3. Apresentação da empresa
const SECOES_EMPRESA = [
    ['localizacao', '3.1 Localização da empresa'],
    ['fundacao', '3.2 Data de fundação da empresa'],
    ['areas', '3.3 Áreas de atuação da empresa'],
    ['setores', '3.4 Setor(es) que estagiou'],
    ['funcionarios', '3.5 Quantidade de funcionários na empresa'],
    ['clientes', '3.6 Perfil de clientes da empresa'],
];

// 5. Considerações finais
const SECOES_FINAIS = [
    ['contribuicoes', '5.1 Contribuições do estágio para sua formação'],
    ['dificuldades', '5.2 Dificuldades encontradas'],
    ['disciplinas', '5.3 Disciplina(s) do curso mais utilizadas no estágio'],
    ['observacoes', '5.4 Demais observações/contribuições'],
];

const LIMITES = {
    curto: 300, // itens da empresa e do cabeçalho das atividades
    longo: 4000, // descrições e considerações
    atividades: 30,
    arquivoBytes: 10 * 1024 * 1024,
    parecer: 2000,
};

const podeEscrever = (curso) => CURSOS_RELATORIO_ESCRITO.includes(curso);

module.exports = { CURSOS_RELATORIO_ESCRITO, SITUACOES_RELATORIO, SECOES_EMPRESA, SECOES_FINAIS, LIMITES, podeEscrever };
