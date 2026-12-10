// Avisos do sino: o texto e a tela de cada tipo. Recebe a notificação com
// { aluno_id, aluno_nome, detalhe, quantidade, rascunho_id }.
const plural = (n, um, varios) => (n === 1 ? um : `${n} ${varios}`);
const telaDoAluno = (n) => `/professor/aluno/${n.aluno_id}`;
const ATIVIDADES = '/aluno/dashboard?aba=atividades';
const FICHAS = '/aluno/dashboard?aba=fichas';

const BANCA = {
    agendada: (de) => `Banca ${de} marcada.`,
    remarcada: (de) => `Banca ${de} alterada: confira data, horário e local.`,
    cancelada: (de) => `Banca ${de} cancelada.`,
    removido: (de) => `Você não participa mais da banca ${de}.`,
};

// O que o estudante recebe
const DO_ESTUDANTE = {
    estagio_aprovado: { icone: 'check', texto: () => 'Seu estágio foi aprovado. Você já pode registrar atividades.', link: () => '/aluno/dashboard' },
    atividade_validada: { icone: 'check', texto: (n) => `${plural(n.quantidade, 'Uma atividade foi validada', 'atividades foram validadas')} pelo supervisor.`, link: () => ATIVIDADES },
    atividade_invalidada: { icone: 'alerta', texto: (n) => `${plural(n.quantidade, 'Uma atividade foi invalidada', 'atividades foram invalidadas')} pelo supervisor.`, link: () => ATIVIDADES },
    horas_concluidas: { icone: 'relogio', texto: () => 'Você cumpriu as horas do estágio. Agora preencha a FAA e envie o relatório.', link: () => '/aluno/dashboard' },
    relatorio_avaliado: {
        icone: 'arquivo', link: () => '/aluno/relatorio',
        texto: (n) => (n.detalhe === 'aprovado' ? 'Seu relatório foi aprovado pelo orientador.' : 'O orientador pediu ajustes no seu relatório.'),
    },
    fac_preenchida: { icone: 'arquivo', texto: () => 'O supervisor preencheu a sua avaliação (FAC).', link: () => FICHAS },
    fapo_preenchida: { icone: 'arquivo', texto: () => 'O orientador preencheu a sua avaliação (FAPO).', link: () => FICHAS },
    banca: { icone: 'calendario', texto: (n) => BANCA[n.detalhe]('do seu estágio'), link: () => '/aluno/dashboard' },
    horas_aproveitadas: { icone: 'relogio', texto: () => 'As horas do seu estágio anterior foram aproveitadas.', link: () => '/aluno/dashboard' },
};

// O que recebem supervisor, orientador, avaliadores e setor de estágios
const DA_EQUIPE = {
    estagio_solicitado: {
        icone: 'mais', texto: (n) => `${n.aluno_nome} enviou um estágio para aprovar.`,
        link: (n) => (n.rascunho_id ? `/professor/estagios/novo?rascunho=${n.rascunho_id}` : '/professor/inicio'),
    },
    novo_supervisionado: { icone: 'usuario', texto: (n) => `Você agora supervisiona o estágio de ${n.aluno_nome}.`, link: telaDoAluno },
    novo_orientado: { icone: 'usuario', texto: (n) => `Você agora orienta o estágio de ${n.aluno_nome}.`, link: telaDoAluno },
    atividades_novas: { icone: 'lista', texto: (n) => `${n.aluno_nome} enviou ${plural(n.quantidade, 'uma atividade', 'atividades')} para validar.`, link: telaDoAluno },
    preencher_fac: { icone: 'arquivo', texto: (n) => `${n.aluno_nome} cumpriu as horas. Preencha a avaliação (FAC).`, link: (n) => `${telaDoAluno(n)}/fac` },
    horas_concluidas: { icone: 'relogio', texto: (n) => `${n.aluno_nome} cumpriu as horas. Faltam o relatório, a FAPO e a banca.`, link: telaDoAluno },
    relatorio_enviado: { icone: 'arquivo', texto: (n) => `${n.aluno_nome} enviou o relatório para avaliação.`, link: (n) => `${telaDoAluno(n)}/relatorio` },
    fac_preenchida: { icone: 'arquivo', texto: (n) => `O supervisor preencheu a FAC de ${n.aluno_nome}.`, link: telaDoAluno },
    banca: {
        icone: 'calendario', texto: (n) => BANCA[n.detalhe](`de ${n.aluno_nome}`),
        link: (n) => (n.detalhe === 'removido' ? '/professor/bancas' : `${telaDoAluno(n)}/banca`),
    },
    desligamento: { icone: 'alerta', texto: (n) => `O desligamento de ${n.aluno_nome} foi registrado.`, link: telaDoAluno },
    horas_solicitadas: { icone: 'relogio', texto: (n) => `${n.aluno_nome} pediu para aproveitar as horas do estágio anterior.`, link: telaDoAluno },
    supervisor_pendente: {
        icone: 'usuario', texto: (n) => `O supervisor informado no estágio de ${n.aluno_nome} não tinha cadastro. Aprove a conta dele.`,
        link: () => '/professor/usuarios?situacao=pendente',
    },
    ata_publicada: { icone: 'arquivo', texto: (n) => `O orientador publicou no SIPAC a ata de ${n.aluno_nome}. Confira e registre o recebimento.`, link: (n) => `${telaDoAluno(n)}#ata-sipac` },
};

module.exports = { DO_ESTUDANTE, DA_EQUIPE };
