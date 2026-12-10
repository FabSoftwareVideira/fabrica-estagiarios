// Acessibilidade (axe-core, WCAG 2.1 A e AA) das telas principais de cada papel.
const { test, expect, PESSOAS, entrarComo, analisarAcessibilidade, resumir } = require('./apoio');

const TELAS = [
    { nome: 'entrada', rota: '/' },
    { nome: 'privacidade', rota: '/privacidade' },
    { nome: 'como funciona', rota: '/como-funciona', abrir: '#passo-supervisor-fac' },
    { nome: 'estudante: painel', rota: '/aluno/dashboard', como: PESSOAS.ana },
    { nome: 'estudante: atividades', rota: '/aluno/dashboard?aba=atividades', como: PESSOAS.ana },
    { nome: 'estudante: fichas', rota: '/aluno/dashboard?aba=fichas', como: PESSOAS.ana },
    { nome: 'perfil', rota: '/perfil', como: PESSOAS.ana },
    { nome: 'assistentes de IA', rota: '/conta/assistentes', como: PESSOAS.ana },
    { nome: 'orientador: estagiários', rota: '/professor/dashboard', como: PESSOAS.orientadora },
    { nome: 'orientador: fichas', rota: '/professor/fichas', como: PESSOAS.orientadora },
    { nome: 'orientador: agenda de bancas', rota: '/professor/bancas', como: PESSOAS.orientadora },
    { nome: 'orientador: FAPO', rota: `/professor/aluno/${PESSOAS.bruno}/fapo`, como: PESSOAS.orientadora },
    { nome: 'setor: acompanhamento', rota: '/professor/acompanhamento', como: PESSOAS.servidora },
    { nome: 'administração', rota: '/professor/administracao', como: PESSOAS.admin },
    { nome: 'supervisor externo', rota: '/professor/dashboard', como: PESSOAS.externo },
    { nome: 'setor: ata no SIPAC', rota: '/professor/administracao/sipac', como: PESSOAS.servidora },
    // estágio encerrado sem a ata no SIPAC, com o passo a passo aberto
    { nome: 'orientador: publicar a ata no SIPAC', rota: `/professor/aluno/${PESSOAS.davi}`, como: PESSOAS.orientadora, abrir: '[data-abrir-modal="sipac-passos"]' },
];

for (const tela of TELAS) {
    test(`sem violações de acessibilidade: ${tela.nome}`, async ({ page, context }) => {
        if (tela.como) await entrarComo(context, tela.como);
        const resposta = await page.goto(tela.rota);
        expect(resposta.status()).toBe(200);
        if (tela.abrir) await page.click(tela.abrir);
        const { violations: violacoes } = await analisarAcessibilidade(page);
        expect(violacoes, resumir(violacoes)).toEqual([]);
    });
}
