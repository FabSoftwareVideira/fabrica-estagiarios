// Ficha de estágio do estudante: ano e semestre são pedidos em qualquer curso,
// inclusive nos técnicos integrados; só o curso integralizado dispensa o semestre.
const { test, expect, PESSOAS, sql, entrarComo } = require('./apoio');

for (const { curso, resumo } of [
    { curso: 'Curso Técnico em Informática Integrado ao Ensino Médio', resumo: '2º ano, 1º semestre.' },
    { curso: 'Agronomia - superior', resumo: '3ª fase (2º ano, 1º semestre).' },
]) {
    test(`pede ano e semestre: ${curso}`, async ({ page, context, request }) => {
        await sql(request, 'UPDATE alunos SET curso = $2 WHERE usuario_id = $1', [PESSOAS.carla, curso]);
        await entrarComo(context, PESSOAS.carla);
        await page.goto('/aluno/estagio');

        const semestre = page.locator('[name="semestre_curso"]');
        const marcarAno = (ano) => page.locator(`[name="ano_curso"][value="${ano}"]`).evaluate((campo) => campo.click());
        await expect(semestre).toBeEnabled();
        await expect(semestre).toHaveAttribute('required', '');
        await marcarAno('2');
        await expect(page.locator('[data-fase-curso]')).toHaveText('Selecione o ano e o semestre em curso.');
        await semestre.evaluate((campo) => { campo.value = '1'; campo.dispatchEvent(new Event('change', { bubbles: true })); });
        await expect(page.locator('[data-fase-curso]')).toHaveText(resumo);

        await marcarAno('integralizado');
        await expect(semestre).toBeDisabled();
        await marcarAno('2');
        await expect(semestre).toBeEnabled();
    });
}
