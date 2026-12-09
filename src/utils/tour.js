// Tour guiado pelo sistema (Driver.js, em src/public/js/tour.js).
//
// Os passos são montados aqui, conforme o papel. Cada um aponta um elemento da
// tela por seletor CSS; o script pula o passo quando o elemento não existe na
// página (por exemplo, um item de menu que a pessoa não tem). Passos sem
// elemento aparecem no centro da tela.
//
// O tour abre sozinho uma vez. Para mostrá-lo de novo a todos depois de mudar os
// passos, suba TOUR_VERSAO (a coluna usuarios.tour_versao guarda a vista).
const TOUR_VERSAO = 1;

const MENU_CONTA = '.nav-user-toggle';
const SINO = '.sino-botao';
const link = (href) => `.main-nav .nav-link[href="${href}"]`;

// O Driver.js desenha título e texto como HTML: o nome da pessoa vai escapado.
const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function primeiroNome(nome) {
    return escapar(String(nome || '').trim().split(/\s+/)[0] || '');
}

function passosDoEstudante({ pendente, assistentes }) {
    if (pendente) {
        return [
            { elemento: SINO, titulo: 'Avisos', texto: 'Quando o setor de estágios aprovar o seu cadastro, o aviso chega aqui e por e-mail.' },
            { elemento: MENU_CONTA, titulo: 'Sua conta', texto: 'Seu perfil e as preferências de e-mail ficam neste menu.' },
        ];
    }
    return [
        { elemento: 'section[aria-labelledby="titulo-horas"]', titulo: 'Suas horas', texto: 'Quantas horas já foram validadas pelo supervisor e quanto falta para concluir.' },
        { elemento: '.proximo-passo', titulo: 'Próximo passo', texto: 'O sistema mostra aqui o que você precisa fazer agora no estágio.' },
        { elemento: link('/aluno/dashboard?aba=atividades'), titulo: 'Atividades', texto: 'Registre as atividades de cada dia. O supervisor valida e as horas entram na conta.' },
        { elemento: link('/aluno/dashboard?aba=fichas'), titulo: 'Fichas', texto: 'FAA, relatório e os documentos do estágio, com o que já foi preenchido.' },
        { elemento: SINO, titulo: 'Avisos', texto: 'Validações, banca, prazos e lembretes chegam aqui.' },
        {
            elemento: MENU_CONTA,
            titulo: 'Sua conta',
            texto: assistentes
                ? 'Seu perfil e os e-mails que você recebe. Em <strong>Assistentes de IA</strong>, conecte o Claude, o ChatGPT ou o Gemini para perguntar sobre o seu estágio.'
                : 'Seu perfil e os e-mails que você recebe ficam neste menu.',
        },
    ];
}

function passosDaEquipe(user, { assistentes }) {
    const externo = user.cargo === 'supervisor';
    const gestao = user.cargo === 'admin' || (user.papeis && user.papeis.servidor && !externo);
    const conta = ['Seu perfil e os e-mails que você recebe'];
    if (gestao) conta.push('a <strong>Administração</strong> (usuários, concedentes, e-mails automáticos)');
    if (assistentes) conta.push('os <strong>Assistentes de IA</strong>: conecte o Claude, o ChatGPT ou o Gemini para perguntar sobre os estágios que você acompanha');
    // as mesmas condições do menu (partials/header.ejs): cada um só ouve falar do que tem
    const papeis = user.papeis || {};
    const comAlunos = externo || papeis.orientador || papeis.supervisor;
    return [
        !externo && papeis.servidor && user.cargo !== 'admin'
            && { elemento: link('/professor/acompanhamento'), titulo: 'Acompanhamento', texto: 'A situação de todos os estágios, com filtros e pendências.' },
        !externo && papeis.servidor
            && { elemento: link('/professor/estagios'), titulo: 'Inclusão de estágios', texto: 'Inclua um estágio e aprove as solicitações enviadas pelos estudantes.' },
        comAlunos && {
            elemento: link('/professor/dashboard'),
            titulo: externo ? 'Supervisionados' : 'Estagiários',
            texto: externo
                ? 'Os estudantes que você supervisiona. Valide as atividades registradas para que as horas contem.'
                : 'Os estudantes que você orienta ou supervisiona, com horas e pendências de cada um.',
        },
        !externo && comAlunos
            && { elemento: link('/professor/fichas'), titulo: 'Fichas', texto: 'FAC, FAPO, FARE e as demais fichas que esperam por você.' },
        !externo && papeis.orientador
            && { elemento: link('/professor/bancas'), titulo: 'Agenda de bancas', texto: 'Agende, remarque e registre as bancas dos estudantes que você orienta.' },
        {
            elemento: SINO,
            titulo: 'Avisos',
            texto: externo ? 'Atividades para validar e avisos dos seus supervisionados chegam aqui.' : 'Atividades para validar, fichas, bancas e prazos chegam aqui.',
        },
        { elemento: MENU_CONTA, titulo: 'Sua conta', texto: `${conta.join(', ').replace(/, ([^,]*)$/, ' e $1')}.` },
    ].filter(Boolean);
}

// Passos e se o tour abre sozinho nesta página.
function montarTour(user, { estudantePendente = false, assistentes = false, caminho = '', pedido = false } = {}) {
    if (!user) return null;
    const passos = [
        {
            titulo: `Boas-vindas${primeiroNome(user.nome) ? `, ${primeiroNome(user.nome)}` : ''}!`,
            texto: 'Em um minuto, veja onde fica cada coisa no Controle de Estágio. Use os botões ou as setas do teclado; <kbd>Esc</kbd> fecha.',
        },
        ...(user.tipo === 'aluno' ? passosDoEstudante({ pendente: estudantePendente, assistentes }) : passosDaEquipe(user, { assistentes })),
        { titulo: 'Pronto!', texto: 'Para rever este tour, use <strong>Fazer o tour</strong> no menu da sua conta.' },
    ];
    // abre sozinho uma vez, menos no fluxo de conectar assistente e para o supervisor que aguarda aprovação
    const foraDoFluxo = caminho.startsWith('/oauth') || (user.cargo === 'supervisor' && !user.supervisorAprovado);
    const pendente = Number.isInteger(user.tourVersao) && user.tourVersao < TOUR_VERSAO;
    return { versao: TOUR_VERSAO, passos, automatico: pedido || (pendente && !foraDoFluxo) };
}

module.exports = { TOUR_VERSAO, montarTour };
