# Assistentes de IA (MCP)

O estudante pode consultar o próprio estágio pelo **Claude** ou pelo **ChatGPT**. O sistema expõe um servidor
[MCP](https://modelcontextprotocol.io) em `https://<domínio>/mcp`. O assistente se conecta a ele depois que o
estudante entra com o Google e autoriza a conexão.

Nesta primeira versão:

- **Só leitura.** Nada é registrado, alterado ou enviado pelo assistente.
- **Só o próprio estágio do estudante.** Orientador, supervisor e setor de estágios não conectam. Uma conta de
  professor que tente autorizar vê a mensagem "Disponível só para estudantes".

## O que o assistente consegue consultar

| Ferramenta | O que devolve |
|---|---|
| `meu_estagio` | Situação (lista de espera, em andamento, aguardando banca, aguardando ata no SIPAC, encerrado, desligado, arquivado), curso, concedente, supervisor, orientador, carga horária e banca agendada |
| `minhas_horas` | Horas validadas, horas aguardando validação, quanto falta, percentual, previsão de término e as atividades ainda não validadas ou invalidadas |
| `minhas_pendencias` | Etapas do cadastro à ata no SIPAC (horas, FAC, FAA, relatório, FAPO, banca, ata), com o que foi concluído, o responsável e a etapa atual |

Nenhuma ferramenta recebe o estudante como parâmetro: a pessoa é sempre a dona do token. As notas da FAC e da FAPO
não são enviadas ao assistente. Os dados vêm das mesmas regras das telas:

- situação: `estagioStatus`;
- etapas: `src/utils/etapasEstagio.js`, a mesma lógica da tela do estudante na área do professor;
- horas: `alunosModel.buscarPorUsuarioId`;
- quem ainda espera a aprovação: `aguardandoAprovacao`.

## Como o estudante conecta

O estudante faz isso uma vez. O endereço também aparece em **Meu perfil → Assistentes conectados**.

### Claude (claude.ai, Claude Desktop e celular)

1. **Configurações → Conectores → Adicionar conector personalizado**.
2. Nome: `Estágio IFC Videira`. URL: `https://<domínio>/mcp`. Deixe em branco o Client ID e o segredo, nas opções
   avançadas: o Claude se registra sozinho.
3. Clique em **Conectar**. Abre a tela do sistema: entre com a conta Google de sempre e clique em **Permitir**.
4. Numa conversa, ative o conector (menu de ferramentas) e pergunte, por exemplo: "Quantas horas faltam no meu estágio?".

O plano gratuito do Claude permite um conector personalizado. Em contas Team ou Enterprise, um administrador da
organização precisa adicionar o conector antes.

### ChatGPT

1. **Configurações → Apps (ou Conectores) → Configurações avançadas → Modo de desenvolvedor**: ative.
2. Em **Apps**, clique em **Criar** (ou **Adicionar servidor MCP**). Nome: `Estágio IFC Videira`. URL:
   `https://<domínio>/mcp`. Autenticação: **OAuth**.
3. Na tela do sistema, entre com o Google e clique em **Permitir**.
4. Numa conversa, escolha o app em **+ → Mais** e faça a pergunta.

A OpenAI muda com frequência os nomes dos menus e os planos com o modo de desenvolvedor. Em contas Business, Enterprise
ou Edu, o administrador do workspace precisa liberar conectores personalizados. Consulte a
[ajuda da OpenAI](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).

### Outros clientes

Qualquer cliente MCP com transporte Streamable HTTP e OAuth 2.1 com registro dinâmico funciona, como Claude Code,
VS Code ou Cursor. Exemplo no Claude Code:

```powershell
claude mcp add --transport http estagio https://<domínio>/mcp
```

### Desconectar

Em **Meu perfil → Assistentes conectados → Desconectar**, ou removendo o conector no próprio assistente. A conexão
também cai sozinha quando a conta é desativada no sistema.

## Variáveis na aba Environment do Dokploy

| Variável | Valor | Para quê |
|---|---|---|
| `MCP_HABILITADO` | `true` | Liga o `/mcp`, o OAuth e as telas de consentimento e de assistentes conectados. Sem ela (ou com outro valor), essas rotas respondem 404 |
| `APP_URL` | `https://<domínio>` | Já existe (links dos e-mails). Precisa ser o endereço público com HTTPS e **sem caminho nem barra no fim**: vira o emissor do OAuth e o recurso `https://<domínio>/mcp` |

Não é preciso credencial nova no Google: o consentimento usa o mesmo login do sistema (`GOOGLE_*`). Depois de mudar a
aba **Environment**, faça um novo **Deploy**. A migração `043_mcp_oauth.sql` cria as tabelas no serviço `migrar`.

Para conferir depois do deploy, abra `https://<domínio>/.well-known/oauth-protected-resource/mcp`: deve aparecer um
JSON com `"resource": "https://<domínio>/mcp"`.

## Como funciona

```
Assistente ──/.well-known/*──▶ descobre o servidor de autorização
           ──POST /register──▶ registro dinâmico (RFC 7591)  ─▶ mcp_clientes
           ──GET /authorize──▶ /oauth/consentimento ─▶ login Google (se preciso) ─▶ Permitir
           ◀── redirect com code ─┘                          ─▶ mcp_conexoes + mcp_codigos
           ──POST /token (PKCE S256)──▶ access token 1 h + refresh token 30 dias ─▶ mcp_tokens
           ──POST /mcp (Bearer)──▶ ferramentas de leitura do estudante
```

- **Biblioteca:** `@modelcontextprotocol/sdk`, com o `mcpAuthRouter` e um provedor próprio
  (`src/mcp/provedorOauth.js`) que grava no Postgres (`src/models/mcpOauth.js`).
- **Transporte:** Streamable HTTP sem estado, um servidor por requisição e respostas em JSON (`src/mcp/rotas.js`).
  Não há sessão MCP, então reinícios e deploys não derrubam conexões.
- **Montagem:** as rotas do protocolo ficam em `src/app.js` antes da sessão, dos leitores de corpo e da verificação
  de origem, porque quem chama são os servidores da OpenAI ou da Anthropic, sem cookie. As telas de consentimento e
  de assistentes conectados usam a sessão normal.
- **Tokens:** opacos, guardados só como hash SHA-256. O token de renovação é trocado a cada uso. Reapresentar um token
  ou código já usado revoga a conexão inteira, porque indica vazamento.
- **Recurso:** os tokens só valem para `APP_URL/mcp`, e pedidos com outro `resource` são recusados.
- **Limites:** o SDK limita por IP os pedidos a `/authorize`, `/token`, `/register` e `/revoke`.
- **Homologação:** a anonimização apaga todas as conexões vindas da produção.

## Privacidade

Ao autorizar, o estudante decide enviar os dados do próprio estágio ao serviço do assistente, que os trata conforme a
política dele. A tela de consentimento diz isso antes do botão **Permitir**, e a página de privacidade do sistema
menciona a conexão. Antes de abrir o recurso para orientadores ou para o setor de estágios, que veriam dados de outros
estudantes, muitos menores de idade, a instituição precisa avaliar a LGPD.
