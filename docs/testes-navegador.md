# Testes no navegador e acessibilidade

Os testes de `tests/*.test.js` (`npm test`) conferem o HTML que o servidor gera. Os de `tests/e2e/*.spec.js`
(`npm run test:e2e`) abrem as telas num **Chromium de verdade**, com o [Playwright](https://playwright.dev), para
conferir o que só acontece no navegador: scripts, menus, cópia para a área de transferência, a CSP e os redirecionamentos.
Junto, o [axe-core](https://github.com/dequelabs/axe-core) varre as telas principais atrás de problemas de
acessibilidade (WCAG 2.1 níveis A e AA, a base do eMAG).

## Como rodar

```powershell
npm ci
npx playwright install chromium
npm run test:e2e
```

O `npx playwright install chromium` baixa o navegador uma vez (cerca de 150 MB). O servidor de teste sobe sozinho
(`tests/e2e/servidor.js`), na porta 4100, com o mesmo banco em memória (PGlite) e as mesmas pessoas dos testes de
integração. Não usa o banco do Docker nem envia e-mails. Para ver o navegador: `npx playwright test --headed`; para
investigar uma falha: `npx playwright show-trace test-results/<teste>/trace.zip`.

No GitHub, o job **🌐 Testes no navegador e acessibilidade** (`.github/workflows/testes.yml`) roda em todo pull request
e antes de cada deploy. Quando falha, o relatório fica nos artefatos do workflow por 7 dias.

## O que é testado

| Arquivo | O quê |
|---|---|
| `tour.spec.js` | O tour abre no primeiro acesso e não volta depois de fechado; "Fazer o tour" reabre; no celular, abre o menu ☰ |
| `assistentes.spec.js` | Copiar o endereço do MCP; **Permitir** volta ao assistente mesmo quando o retorno dele repassa a outro domínio (o caso do Gemini, que a CSP travava); o aviso de remover o conector depois de desconectar |
| `ficha-estagio.spec.js` | A ficha de estágio pede ano e semestre em qualquer curso; só o curso integralizado dispensa o semestre |
| `acessibilidade.spec.js` | Varredura do axe-core nas telas principais de cada papel |

## Escrever um teste

- Entre como alguém com `entrarComo(context, PESSOAS.ana)`: o servidor de teste aceita o cabeçalho `x-usuario`,
  como os testes de integração. Os dados são refeitos antes de cada teste.
- O tour fica marcado como visto para todos; para testá-lo, `semear(request, { tour: true })`.
- `sql(request, 'SELECT ...')` consulta o banco do servidor de teste.
- Para incluir uma tela na varredura de acessibilidade, acrescente-a em `TELAS`, em `acessibilidade.spec.js`.
- As animações ficam desligadas (`reducedMotion: 'reduce'`): o axe mede as cores no meio de uma transição e acusaria
  contraste falso.
