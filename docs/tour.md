# Tour guiado

Na primeira vez que a pessoa entra depois do login, um tour mostra onde fica cada coisa no sistema. Ele destaca um
item por vez (menu, avisos, cards do painel) com um balão de explicação, e a pessoa avança com **Próximo**/**Voltar**,
com as setas do teclado ou fecha com **Esc** ou no ×.

- Usa a [Driver.js](https://driverjs.com) (MIT), instalada pelo npm e servida pelo próprio sistema em `/vendor/driver/`.
  Nada vem de CDN e a CSP não muda.
- Abre sozinho **uma vez**. Terminar ou fechar grava em `usuarios.tour_versao` (migração 045) a versão vista.
- Para rever: **Fazer o tour**, no menu da conta. O do estudante passa pelo painel; o da equipe roda na página atual.
- Não abre sozinho no fluxo de conectar assistente de IA (`/oauth/...`) nem para o supervisor externo que aguarda
  aprovação.

## Passos

Os passos ficam em `src/utils/tour.js`, por papel, com as mesmas condições do menu (`partials/header.ejs`):

| Papel | Passos |
|---|---|
| Estudante | Suas horas, próximo passo, Atividades, Fichas, avisos e conta |
| Estudante aguardando aprovação | Avisos e conta |
| Orientador / supervisor do IFC | Estagiários, Fichas, Agenda de bancas (quem orienta), avisos e conta |
| Setor de estágios | Acompanhamento, Inclusão de estágios, avisos e conta (com Administração) |
| Supervisor externo | Supervisionados, avisos e conta |

Todos começam com as boas-vindas e terminam lembrando do **Fazer o tour**. O passo da conta cita os **Assistentes de
IA** quando o MCP está ligado para aquele papel. Um passo cujo elemento não está na página é pulado; no celular, o tour
abre o menu ☰ para destacar os itens que ficam dentro dele.

## Mudar o tour

1. Edite os passos em `src/utils/tour.js` (seletor CSS do elemento, título e texto; o texto aceita HTML simples).
2. Para mostrar o tour de novo a **todos**, suba `TOUR_VERSAO` no mesmo arquivo. Quem já viu a versão anterior vê a
   nova uma vez.
3. Rode `tests/tour.integration.test.js`.
