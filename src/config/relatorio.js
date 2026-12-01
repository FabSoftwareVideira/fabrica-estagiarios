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

// Cada item: [chave, título, dica, máximo de caracteres, campo, opções]. O campo é
// 'linha' (uma linha), 'texto' (caixa de texto) ou 'opcoes' (escolha uma das opções). Os limites são curtos de
// propósito: o relatório pede respostas objetivas, não textos longos.

const FAIXAS_FUNCIONARIOS = ['Até 9', 'De 10 a 49', 'De 50 a 99', 'De 100 a 499', '500 ou mais'];

// 3. Apresentação da empresa
const SECOES_EMPRESA = [
    ['localizacao', '3.1 Localização da empresa', 'Endereço e cidade da unidade onde você estagiou.', 120, 'linha'],
    ['fundacao', '3.2 Data de fundação da empresa', 'O ano já basta, se não souber a data exata.', 30, 'linha'],
    ['areas', '3.3 Áreas de atuação da empresa', 'O que a empresa faz, em poucas palavras: ramo, produtos ou serviços.', 200, 'texto'],
    ['setores', '3.4 Setor(es) que estagiou', 'Só os nomes dos setores ou departamentos.', 120, 'linha'],
    ['funcionarios', '3.5 Quantidade de funcionários na empresa', 'Escolha a faixa mais próxima.', 20, 'opcoes', FAIXAS_FUNCIONARIOS],
    ['clientes', '3.6 Perfil de clientes da empresa', 'Quem compra ou usa o que a empresa oferece, em uma ou duas frases.', 200, 'texto'],
];

// 5. Considerações finais
const SECOES_FINAIS = [
    ['contribuicoes', '5.1 Contribuições do estágio para sua formação', 'O que você aprendeu e como isso ajuda na sua formação e no seu futuro profissional.', 800, 'texto'],
    ['dificuldades', '5.2 Dificuldades encontradas', 'Desafios técnicos ou de rotina e como você lidou com eles.', 600, 'texto'],
    ['disciplinas', '5.3 Disciplina(s) do curso mais utilizadas no estágio', 'Quais disciplinas e em que situações do estágio.', 400, 'texto'],
    ['observacoes', '5.4 Demais observações/contribuições', 'Sugestões, agradecimentos ou o que mais quiser registrar.', 400, 'texto'],
];

const LIMITES = {
    area: 100, // área/setor do estágio (item 2)
    // campos de cada atividade (item 4)
    atividade: { nome: 100, setor: 80, objetivo: 200, descricao: 1500 },
    atividades: 30,
    arquivoBytes: 10 * 1024 * 1024,
    parecer: 2000,
};

const podeEscrever = (curso) => CURSOS_RELATORIO_ESCRITO.includes(curso);

// Etapas do relatório escrito no sistema (uma tela para cada). As quatro
// primeiras guardam uma parte do rascunho; a última revisa e envia.
const ETAPAS_RELATORIO = [
    { chave: 'estagio', titulo: 'Dados do estágio', secao: '1 e 2' },
    { chave: 'empresa', titulo: 'Empresa', secao: '3' },
    { chave: 'atividades', titulo: 'Atividades', secao: '4' },
    { chave: 'consideracoes', titulo: 'Considerações finais', secao: '5' },
    { chave: 'revisao', titulo: 'Revisão e envio', secao: '' },
];
const CHAVES_ETAPAS = ETAPAS_RELATORIO.map((e) => e.chave);

module.exports = {
    CURSOS_RELATORIO_ESCRITO, SITUACOES_RELATORIO, FAIXAS_FUNCIONARIOS, SECOES_EMPRESA, SECOES_FINAIS, LIMITES, ETAPAS_RELATORIO, CHAVES_ETAPAS, podeEscrever,
};
