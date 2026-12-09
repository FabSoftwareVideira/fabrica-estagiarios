// Testes no navegador (Playwright + axe-core): npm run test:e2e
// O servidor sobe sozinho (tests/e2e/servidor.js), com banco em memória.
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
    testDir: 'tests/e2e',
    testMatch: '*.spec.js',
    // um banco só para todos os testes: um de cada vez
    workers: 1,
    fullyParallel: false,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: 'http://127.0.0.1:4100',
        locale: 'pt-BR',
        timezoneId: 'America/Sao_Paulo',
        // sem animações: o axe mede as cores no meio de um fade e acusa contraste falso
        reducedMotion: 'reduce',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: {
        command: 'node tests/e2e/servidor.js',
        url: 'http://127.0.0.1:4100/privacidade',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
    },
});
