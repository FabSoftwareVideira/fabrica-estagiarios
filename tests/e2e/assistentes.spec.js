// Assistentes de IA no navegador: copiar o endereço, autorizar e voltar ao
// assistente mesmo quando o retorno dele repassa a outro domínio (caso do Gemini),
// e o aviso de remover o conector depois de desconectar.
const { test, expect, PESSOAS, entrarComo, sql, analisarAcessibilidade, resumir } = require('./apoio');

const ENDERECO = 'http://127.0.0.1:4100/mcp';

test('copiar o endereço do servidor', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await entrarComo(context, PESSOAS.ana);
    await page.goto('/conta/assistentes');

    await expect(page.locator('#endereco-mcp')).toHaveValue(ENDERECO);
    // o nome do botão muda para "Copiado!": localiza pela posição, não pelo texto
    const copiar = page.locator('.campo-copiar button');
    await copiar.click();
    await expect(copiar).toHaveText('Copiado!');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ENDERECO);
});

test('Permitir volta ao assistente mesmo com retorno que repassa a outro domínio; desconectar avisa', async ({ page, context, request }) => {
    await entrarComo(context, PESSOAS.ana);
    // o assistente de mentira: o retorno dele redireciona para um terceiro domínio, como o
    // do Gemini. O terceiro é o próprio servidor de teste por "localhost", que para o
    // navegador é outra origem (a página está em 127.0.0.1).
    await page.route('https://assistente.test/**', (rota) => rota.fulfill({
        status: 302, headers: { location: `http://localhost:4100/privacidade${new URL(rota.request().url()).search}` },
    }));

    const registro = await request.post('/register', {
        data: { client_name: 'Assistente de Teste', redirect_uris: ['https://assistente.test/callback'], token_endpoint_auth_method: 'none' },
    });
    const { client_id: clientId } = await registro.json();
    const consulta = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: 'https://assistente.test/callback', state: 'xyz',
        code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256', resource: ENDERECO,
    });
    await page.goto(`/authorize?${consulta}`);
    await page.getByRole('button', { name: 'Permitir' }).click();

    await expect(page).toHaveURL(/^http:\/\/localhost:4100\/privacidade\?code=[^&]+&state=xyz$/);

    // o assistente troca o código pelos tokens (desafio e verificador do exemplo da RFC 7636)
    const token = await request.post('/token', {
        form: {
            grant_type: 'authorization_code', code: new URL(page.url()).searchParams.get('code'), client_id: clientId,
            code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', redirect_uri: 'https://assistente.test/callback', resource: ENDERECO,
        },
    });
    expect(token.status(), await token.text()).toBe(200);

    await page.goto('/conta/assistentes');
    await expect(page.getByText('Assistente de Teste')).toBeVisible();
    await page.getByRole('button', { name: 'Desconectar' }).click();
    await expect(page.getByText('Falta remover o conector no assistente.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Conectores do ChatGPT/ })).toHaveAttribute('href', 'https://chatgpt.com/settings/connectors');
});

test('supervisor vê o selo da atividade registrada pelo assistente, sem violar a acessibilidade', async ({ page, context, request }) => {
    await sql(request, `INSERT INTO atividades (aluno_id, data, hora_inicio, hora_fim, horas, descricao, origem)
        VALUES ($1, '2026-12-07', '08:00', '12:00', 4, 'Poda das macieiras', 'assistente')`, [PESSOAS.ana]);
    await entrarComo(context, PESSOAS.supervisor);
    await page.goto(`/professor/aluno/${PESSOAS.ana}?aba=atividades`);

    const linha = page.getByRole('row', { name: /Poda das macieiras/ });
    await expect(linha.locator('.selo-assistente')).toHaveText('pelo assistente');
    const { violations: violacoes } = await analisarAcessibilidade(page);
    expect(violacoes, resumir(violacoes)).toEqual([]);
});
