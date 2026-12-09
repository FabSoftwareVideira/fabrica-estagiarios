// Tour guiado no navegador: abre no primeiro acesso, destaca os itens e, no
// celular, abre o menu ☰ para mostrar o que fica dentro dele.
const { test, expect, PESSOAS, semear, sql, entrarComo } = require('./apoio');

const balao = (page) => page.locator('.driver-popover');

test('estudante: abre no primeiro acesso, avança pelo teclado e não volta depois de fechado', async ({ page, context, request }) => {
    await semear(request, { tour: true });
    await entrarComo(context, PESSOAS.ana);
    await page.goto('/aluno/dashboard');

    await expect(balao(page).locator('.driver-popover-title')).toHaveText('Boas-vindas, Ana!');
    await expect(balao(page).locator('.driver-popover-progress-text')).toHaveText('1 de 8');
    await page.getByRole('button', { name: 'Próximo' }).click();
    await expect(balao(page).locator('.driver-popover-title')).toHaveText('Suas horas');
    await expect(page.locator('section[aria-labelledby="titulo-horas"]')).toHaveClass(/driver-active-element/);

    await page.keyboard.press('Escape');
    await expect(balao(page)).toHaveCount(0);
    await expect.poll(async () => (await sql(request, 'SELECT tour_versao FROM usuarios WHERE id = $1', [PESSOAS.ana]))[0].tour_versao).toBe(1);
    await page.reload();
    await expect(page.locator('#tour-dados')).toHaveCount(0);
});

test('"Fazer o tour" no menu da conta abre de novo', async ({ page, context }) => {
    await entrarComo(context, PESSOAS.ana);
    await page.goto('/perfil');
    await page.locator('.nav-user-toggle').click();
    await page.getByRole('link', { name: 'Fazer o tour' }).click();
    await expect(page).toHaveURL(/\/aluno\/dashboard$/);
    await expect(balao(page).locator('.driver-popover-title')).toHaveText('Boas-vindas, Ana!');
});

test('celular: o tour abre o menu ☰ para destacar os itens e o fecha no fim', async ({ page, context }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await entrarComo(context, PESSOAS.orientadora);
    await page.goto('/professor/dashboard?tour=1');

    const menu = page.locator('.nav-toggle');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Próximo' }).click();
    await expect(balao(page).locator('.driver-popover-title')).toHaveText('Estagiários');
    await expect(page.locator('.main-nav .nav-link[href="/professor/dashboard"]')).toBeVisible();
    // o endereço perde o ?tour=1, para não reabrir ao atualizar
    await expect(page).toHaveURL(/\/professor\/dashboard$/);

    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
});
