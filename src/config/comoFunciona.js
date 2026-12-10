// Conteúdo da tela "Como funciona" (/como-funciona): o caminho de um estágio,
// passo a passo, com quem faz cada coisa. Ao mudar uma regra do sistema, atualize
// o passo correspondente (e docs/funcionamento.md).
//
// Cada passo: id, fase, papel, título, resumo, detalhes (o que fazer), onde (tela
// no sistema), avisos (e-mails e sino disparados) e depois (ids dos próximos passos).

const PAPEIS = [
    { id: 'estudante', nome: 'Estudante', icone: 'usuario', resumo: 'Cadastra o estágio, registra as atividades, preenche a autoavaliação e envia o relatório.' },
    { id: 'orientador', nome: 'Orientador', icone: 'usuarios', resumo: 'Aprova o estágio, acompanha, aprova o relatório, avalia e conduz a banca até a ata.' },
    { id: 'supervisor', nome: 'Supervisor', icone: 'escudo', resumo: 'Na concedente, valida as horas registradas e avalia o estagiário (FAC).' },
    { id: 'setor', nome: 'Setor de estágios', icone: 'arquivo', resumo: 'Cadastra concedentes e supervisores, aprova estágios, acompanha todos e recebe a ata.' },
];

const FASES = [
    { id: 'cadastro', nome: 'Cadastro do estágio' },
    { id: 'atividades', nome: 'Atividades e horas' },
    { id: 'final', nome: 'Fichas e relatório' },
    { id: 'banca', nome: 'Banca' },
    { id: 'encerramento', nome: 'Encerramento' },
];

const PASSOS = [
    // ── Cadastro ─────────────────────────────────────────────────────────────
    {
        id: 'setor-preparar', fase: 'cadastro', papel: 'setor',
        titulo: 'Cadastrar concedentes e supervisores',
        resumo: 'Deixa prontas as listas que o estudante usa no cadastro.',
        detalhes: [
            'Cadastra as empresas e pessoas que oferecem estágio, com CPF ou CNPJ.',
            'Cadastra o supervisor externo (quem não tem e-mail do IFC). Servidores do IFC entram com a própria conta e já aparecem na lista.',
            'Aprova as contas de supervisor que ficaram pendentes.',
        ],
        onde: 'Administração › Concedentes · Usuários › Pendentes',
        depois: ['estudante-cadastrar'],
    },
    {
        id: 'estudante-cadastrar', fase: 'cadastro', papel: 'estudante',
        titulo: 'Cadastrar o estágio',
        resumo: 'Entra com a conta Google e preenche o estágio em etapas.',
        detalhes: [
            'Na tela inicial, clica em "Iniciar meu estágio" e entra com o Google.',
            'Informa os próprios dados, escolhe o orientador, a concedente e o supervisor, e preenche os horários.',
            'Supervisor fora da lista: marca "Meu supervisor não está na lista" e informa nome, e-mail, função e CPF.',
            'Concedente fora da lista: salva o rascunho e pede o cadastro ao setor.',
            'Pode salvar rascunho e continuar depois.',
        ],
        onde: 'Iniciar meu estágio · Cadastrar meu estágio',
        depois: ['estudante-enviar'],
    },
    {
        id: 'estudante-enviar', fase: 'cadastro', papel: 'estudante',
        titulo: 'Enviar para aprovação',
        resumo: 'Envia o cadastro e aguarda a análise.',
        detalhes: [
            'Enquanto espera, vê "Seu cadastro está em análise" e pode corrigir e reenviar.',
            'Ainda não registra atividades.',
        ],
        onde: 'Cadastrar meu estágio › Enviar para aprovação',
        avisos: ['E-mail ao orientador: "Estágio para aprovar"', 'Sino do orientador e do setor de estágios'],
        depois: ['orientador-aprovar', 'setor-aprovar'],
    },
    {
        id: 'orientador-aprovar', fase: 'cadastro', papel: 'orientador',
        titulo: 'Revisar e aprovar o estágio',
        resumo: 'Confere os dados que o estudante enviou e aprova.',
        detalhes: [
            'Abre a solicitação já preenchida, corrige o que precisar e aprova.',
            'Supervisor informado pelo estudante: a conta é criada pendente, e o setor aprova o acesso dele.',
        ],
        onde: 'E-mail "Revisar e aprovar" · Inclusão de estágios › Estágios para aprovar',
        avisos: ['Sino do estudante: estágio aprovado', 'Supervisor novo: aviso no sino do setor'],
        depois: ['estudante-atividades'],
    },
    {
        id: 'setor-aprovar', fase: 'cadastro', papel: 'setor',
        titulo: 'Aprovar ou incluir o estágio',
        resumo: 'Também pode aprovar a solicitação, ou incluir o estágio direto.',
        detalhes: [
            'Aprova a solicitação do estudante na mesma tela do orientador.',
            'Inclui o estágio direto, quando o estudante não fez o cadastro.',
            'Supervisor novo aprovado pelo setor já entra com acesso e recebe um e-mail.',
        ],
        onde: 'Inclusão de estágios',
        avisos: ['E-mail ao supervisor novo com o acesso, quando a conta é aprovada'],
        depois: ['estudante-atividades'],
    },

    // ── Atividades ───────────────────────────────────────────────────────────
    {
        id: 'estudante-atividades', fase: 'atividades', papel: 'estudante',
        titulo: 'Registrar as atividades',
        resumo: 'Lança o que fez em cada dia de estágio.',
        detalhes: [
            'Data, horário e descrição de cada atividade, em qualquer dia exceto domingo, até 6 horas por dia.',
            'A atividade fica aguardando a validação do supervisor.',
            'Se habilitado, também pode registrar pelo assistente de IA (Claude ou ChatGPT).',
        ],
        onde: 'Painel › Atividades › Nova atividade',
        avisos: ['Sino do supervisor: atividades para validar', 'Lembrete por e-mail a quem está sem registrar'],
        depois: ['supervisor-validar'],
    },
    {
        id: 'supervisor-validar', fase: 'atividades', papel: 'supervisor',
        titulo: 'Validar as horas',
        resumo: 'Confere cada atividade e valida ou invalida.',
        detalhes: [
            'Só as horas validadas contam para a carga horária.',
            'Invalidada, a atividade deixa de contar, e o estudante registra outra.',
            'Pode receber um resumo semanal por e-mail com as horas da semana.',
        ],
        onde: 'Estagiários › estudante › Atividades',
        avisos: ['Sino do estudante: atividade validada ou invalidada'],
        depois: ['carga-completa'],
    },
    {
        id: 'setor-acompanhar', fase: 'atividades', papel: 'setor',
        titulo: 'Acompanhar todos os estágios',
        resumo: 'Vê o andamento e as pendências de cada estudante.',
        detalhes: [
            'Painel com horas, pendências e etapas de todos os estágios.',
            'Registra desligamentos e reabre estágios quando necessário.',
            'Liga e desliga os e-mails automáticos.',
        ],
        onde: 'Acompanhamento · Administração › E-mails automáticos',
        depois: [],
    },
    {
        id: 'orientador-acompanhar', fase: 'atividades', papel: 'orientador',
        titulo: 'Acompanhar os orientandos',
        resumo: 'Vê as horas e as pendências de cada orientando.',
        detalhes: [
            'O painel mostra o que é a vez de cada um: estudante, supervisor ou orientador.',
            'Não valida atividades: isso é do supervisor.',
        ],
        onde: 'Estagiários · Fichas',
        depois: [],
    },
    {
        id: 'carga-completa', fase: 'atividades', papel: 'estudante', marco: true,
        titulo: 'Carga horária cumprida',
        resumo: 'Com as horas validadas completas, o estágio passa para a etapa final.',
        detalhes: [
            'O sistema muda o estágio para "concluído" sozinho.',
            'A partir daqui começam as fichas, o relatório e o prazo de 60 dias para a banca.',
        ],
        onde: 'Automático',
        avisos: ['E-mail ao estudante, ao orientador e ao supervisor: "Horas cumpridas: tarefas finais"'],
        depois: ['estudante-fichas', 'supervisor-fac', 'orientador-relatorio'],
    },

    // ── Fichas e relatório ───────────────────────────────────────────────────
    {
        id: 'estudante-fichas', fase: 'final', papel: 'estudante',
        titulo: 'Autoavaliação e relatório',
        resumo: 'Preenche a FAA e envia o relatório final.',
        detalhes: [
            'FAA (autoavaliação): notas de 0 a 10 em cada critério e as atividades do estágio.',
            'Relatório: envia o PDF no modelo do curso (até 10 MB). No Técnico em Informática, pode escrever no próprio sistema.',
        ],
        onde: 'Painel › Fichas',
        avisos: ['Sino do orientador: relatório enviado'],
        depois: ['orientador-relatorio'],
    },
    {
        id: 'supervisor-fac', fase: 'final', papel: 'supervisor',
        titulo: 'Avaliar o estagiário (FAC)',
        resumo: 'Dá as notas da concedente; a média vai para a ata.',
        detalhes: [
            'Notas de 0 a 10 em dez critérios, com a média calculada na hora.',
            'Depois de salva a FAC, as horas validadas ficam travadas.',
            'Sem FAC no sistema, o orientador digita na ata a nota da ficha em papel.',
        ],
        onde: 'Estagiários › estudante › FAC',
        avisos: ['Sino do estudante e do orientador: FAC preenchida'],
        depois: ['orientador-banca'],
    },
    {
        id: 'orientador-relatorio', fase: 'final', papel: 'orientador',
        titulo: 'Aprovar o relatório e preencher a FAPO',
        resumo: 'Lê o relatório, aprova ou devolve, e dá a nota do orientador.',
        detalhes: [
            'Devolve com parecer, se precisar de ajustes; o estudante corrige e reenvia.',
            'FAPO: nota de 0 a 10 do orientador.',
        ],
        onde: 'Fichas › estudante',
        avisos: ['Sino do estudante: relatório aprovado ou devolvido'],
        depois: ['orientador-banca'],
    },

    // ── Banca ────────────────────────────────────────────────────────────────
    {
        id: 'orientador-banca', fase: 'banca', papel: 'orientador',
        titulo: 'Marcar a banca',
        resumo: 'Escolhe data, local e avaliadores, depois de aprovar o relatório.',
        detalhes: [
            'Prazo: 60 dias depois de cumpridas as horas. Com 30 dias sem banca, estudante e orientador recebem um aviso.',
            'O supervisor pode ser convidado, sem ser avaliador.',
            'Só o orientador do estudante marca, remarca ou cancela.',
        ],
        onde: 'Agenda de bancas · Estagiários › estudante › Banca',
        avisos: ['Convite de agenda por e-mail aos participantes, com o relatório anexado'],
        depois: ['estudante-banca'],
    },
    {
        id: 'estudante-banca', fase: 'banca', papel: 'estudante',
        titulo: 'Apresentar na banca',
        resumo: 'Apresenta o estágio aos avaliadores.',
        detalhes: ['Data, horário e local aparecem no painel do estudante.'],
        onde: 'Painel',
        depois: ['orientador-ata'],
    },
    {
        id: 'orientador-ata', fase: 'banca', papel: 'orientador',
        titulo: 'Preencher a ata',
        resumo: 'Registra o resultado da banca e encerra o estágio.',
        detalhes: [
            'A nota final é a soma de nota × peso das fichas, dividida por 10.',
            'Ao concluir, atividades e fichas ficam só para consulta. O orientador ou o administrador pode reabrir.',
        ],
        onde: 'Estagiários › estudante › Ata da banca',
        depois: ['orientador-sipac'],
    },

    // ── Encerramento ─────────────────────────────────────────────────────────
    {
        id: 'orientador-sipac', fase: 'encerramento', papel: 'orientador',
        titulo: 'Publicar a ata no SIPAC',
        resumo: 'Cadastra a ata no SIPAC e informa o número no sistema.',
        detalhes: [
            'No SIPAC: Protocolo › Menu › Documentos › Cadastrar Documento, tipo ATA, com o PDF da ata.',
            'Assinantes: os membros da banca e o próprio orientador. Interessado: o estudante.',
            'A página do estudante mostra o passo a passo, com cada valor pronto para copiar.',
        ],
        onde: 'Estagiários › estudante › Publicar a ata no SIPAC',
        avisos: ['Sino do setor de estágios: ata publicada'],
        depois: ['setor-receber'],
    },
    {
        id: 'setor-receber', fase: 'encerramento', papel: 'setor',
        titulo: 'Conferir e receber a ata',
        resumo: 'Confere o documento no SIPAC e registra o recebimento.',
        detalhes: ['Com o recebimento registrado, o processo do estágio termina.'],
        onde: 'Acompanhamento › estudante',
        depois: [],
    },
];

// Caminhos que fogem do fluxo principal
const DESVIOS = [
    {
        titulo: 'Desligamento',
        papeis: ['orientador', 'setor', 'estudante'],
        texto: 'O orientador ou o setor registra o desligamento antes da banca. Para aproveitar as horas validadas, o estudante pede em Fichas e entrega a ficha assinada; elas contam depois que o orientador ou o setor confirma. O estudante pode começar outro estágio.',
    },
    {
        titulo: 'Supervisor sem cadastro',
        papeis: ['estudante', 'orientador', 'setor', 'supervisor'],
        texto: 'O estudante informa os dados do supervisor no cadastro. Na aprovação, a conta é criada; se quem aprovou foi o orientador, o setor libera o acesso em Usuários › Pendentes. O supervisor recebe um e-mail para entrar com a conta Google daquele endereço.',
    },
    {
        titulo: 'Reabrir o estágio',
        papeis: ['orientador', 'setor'],
        texto: 'Depois da ata, atividades e fichas ficam só para consulta. O orientador ou o administrador pode reabrir para corrigir, e a publicação no SIPAC volta a ficar pendente.',
    },
];

// Confere as ligações entre os passos (usado pelos testes).
function conferir() {
    const ids = new Set(PASSOS.map((p) => p.id));
    const fases = new Set(FASES.map((f) => f.id));
    const papeis = new Set(PAPEIS.map((p) => p.id));
    const erros = [];
    for (const passo of PASSOS) {
        if (!fases.has(passo.fase)) erros.push(`${passo.id}: fase desconhecida`);
        if (!papeis.has(passo.papel)) erros.push(`${passo.id}: papel desconhecido`);
        for (const proximo of passo.depois || []) if (!ids.has(proximo)) erros.push(`${passo.id}: próximo passo inexistente (${proximo})`);
    }
    return erros;
}

const porId = Object.fromEntries(PASSOS.map((p) => [p.id, p]));

module.exports = { PAPEIS, FASES, PASSOS, DESVIOS, porId, conferir };
