# Assistentes de IA (MCP)

O estudante pode consultar o próprio estágio pelo **Claude** ou pelo **ChatGPT**. Com `MCP_EQUIPE_HABILITADO`, a
equipe do IFC também pode consultar os estágios que acompanha. O sistema expõe um servidor
[MCP](https://modelcontextprotocol.io) em `https://<domínio>/mcp`. O assistente se conecta a ele depois que a
pessoa entra com o Google e autoriza a conexão.

- **Só leitura, com uma exceção.** Com `MCP_ATIVIDADES_HABILITADO`, o estudante pode registrar atividades pelo
  assistente (veja [Registrar atividades pelo assistente](#registrar-atividades-pelo-assistente)). Nada mais é
  registrado, alterado ou enviado.
- **Cada um vê o que vê nas telas.** O estudante vê só o próprio estágio. Orientador e supervisor do IFC veem os
  estudantes do próprio painel. Setor de estágios e administrador veem todos.
- **Supervisor externo (de empresa) não conecta.** A tela de consentimento mostra "Indisponível para supervisores
  externos", e um token dele é recusado no `/mcp`.

| Quem | Escopo OAuth | Variável que libera |
|---|---|---|
| Estudante | `estagio:leitura` | `MCP_HABILITADO=true` |
| Estudante, para registrar atividades | `estagio:atividades` (junto com `estagio:leitura`) | `MCP_HABILITADO=true` **e** `MCP_ATIVIDADES_HABILITADO=true` |
| Orientador, supervisor do IFC, setor de estágios, administrador | `estagios:equipe` | `MCP_HABILITADO=true` **e** `MCP_EQUIPE_HABILITADO=true` |

O escopo não depende do que o assistente pede: vale o do papel de quem autoriza. Os papéis são conferidos de novo a
cada chamada, então quem perde um papel, tem a conta desativada ou deixa de ser liberado pela variável perde o acesso
na hora.

## O que o estudante consulta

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

## Registrar atividades pelo assistente

Com `MCP_ATIVIDADES_HABILITADO=true`, o estudante ganha a ferramenta `registrar_atividade` (data, início, fim e
descrição). Exemplo: "registra hoje das 8h às 12h: poda das macieiras".

- **Mesmas regras da tela "Nova atividade".** Usa `validarDadosAtividade` e `atividadesModel.criar`: até 6 horas por
  atividade e por dia, nada aos domingos, término depois do início, descrição de até 140 caracteres, só com o estágio
  em andamento (não arquivado nem encerrado). O supervisor recebe o aviso de atividades novas, como pela tela.
- **Entra aguardando validação.** O assistente não valida, não altera e não exclui atividades; correções são feitas na
  tela, enquanto a atividade não for validada.
- **Marcada para o supervisor.** A atividade grava `origem = 'assistente'` e a conexão (`mcp_conexao_id`, migração
  `047_atividade_pelo_assistente.sql`). O supervisor e o estudante veem o selo "pelo assistente" na lista. Se o
  estudante editar a atividade pela tela, ela volta a ser do sistema.
- **"Hoje" em Brasília.** A descrição da ferramenta traz a data de hoje no fuso de Brasília, e a resposta repete o dia
  da semana e a data gravados, para o assistente não errar o dia.
- **Escopo próprio.** O consentimento avisa que o assistente poderá "registrar atividades em seu nome", e a lista de
  assistentes conectados mostra "consulta e registra atividades". Quem conectou antes da variável continua só
  consultando: a ferramenta responde que é preciso desconectar e conectar de novo. Desligando a variável, a ferramenta
  some na hora, mesmo para quem tem o escopo.

## O que a equipe consulta

| Ferramenta | Quem tem | O que devolve |
|---|---|---|
| `meus_estagiarios` | Equipe | Os estudantes da pessoa: a mesma lista do painel (`alunosModel.listar`) ou, para o setor e o administrador, a do Acompanhamento. Traz situação, concedente, responsáveis, horas, banca, pendências e o papel da pessoa em cada estágio. Aceita filtros por situação, curso, nome e "só com pendências", e é paginada de 25 em 25 |
| `estagio_do_estudante` | Equipe | O detalhe de um estudante, pelo id, matrícula ou parte do nome: o mesmo que o estudante vê, com horas e etapas. Passa por `podeVerAluno`, a guarda da tela do estudante, que inclui os avaliadores da banca. Com nomes repetidos, devolve a lista para escolher |
| `minhas_tarefas` | Equipe | O que espera a pessoa. Supervisor: atividades a validar e FAC. Orientador: relatórios a avaliar, bancas a agendar, atas a concluir, prazos da banca e estágios a aprovar. Todos: próximas bancas. Setor: solicitações a aprovar, atas a registrar no SIPAC, prazos vencidos e supervisores aguardando aprovação |
| `indicadores` | Setor e administrador | Totais por situação e por curso, com pendências e progresso médio, sem nomes |

**Não vão para o assistente:** CPF, e-mail, telefone, endereço, as notas da FAC e da FAPO e o motivo do desligamento
(aparece só "Desligado: aguarda novo estágio").

**Registro de consultas:** cada chamada da equipe grava quem consultou, a ferramenta, o estudante (quando é um só),
quantos estudantes vieram na resposta e quando. O registro fica na tabela `mcp_consultas` (migração 044). O
administrador vê as 300 mais recentes em **Administração → Consultas por assistentes de IA**. Revogar a conexão não
apaga o registro. As consultas do estudante ao próprio estágio não são registradas.

## Como conectar

A pessoa (estudante ou equipe) faz isso uma vez, a partir de **Meu perfil → Assistentes de IA** ou da tela
**Assistentes conectados** (`/conta/assistentes`). Ali ficam:

- **Adicionar ao Claude**: abre o claude.ai com o "Adicionar conector personalizado" já preenchido (nome e endereço),
  pelo [link de conector não listado](https://claude.com/docs/connectors/custom/add-unlisted). A pessoa confirma no
  Claude e clica em **Permitir** na tela do sistema. O botão só aparece quando `APP_URL` é HTTPS, sem porta e fora
  de `localhost`, porque o claude.ai não alcança outros endereços. Também aparece no card do perfil.
- **ChatGPT**: a OpenAI não tem link que preencha o conector. A tela mostra os passos, um botão **Copiar endereço** e
  um botão **Abrir o ChatGPT**, que leva aos conectores (`https://chatgpt.com/settings/connectors`).
- **Gemini**: aceita MCP remoto como app personalizado no Gemini pela web (Configurações → Apps conectados), com o
  mesmo OAuth com registro dinâmico. Também sem link que preencha: botões **Copiar endereço** e **Abrir o Gemini**.
  Ainda não está disponível em todas as contas e regiões.
- **Outros assistentes**: o endereço e os comandos do Claude Code e do Gemini CLI, com botões de copiar.

Os links são montados por `linksDeConexao` (`src/mcp/config.js`) a partir de `APP_URL`, então cada ambiente gera os
seus.

### Claude (claude.ai, Claude Desktop e celular)

Pelo botão **Adicionar ao Claude**, ou à mão:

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

Em **Meu perfil → Assistentes conectados → Desconectar**, ou removendo o conector no próprio assistente.
**Desconectar** no sistema revoga os tokens e corta o acesso na hora, mas não apaga o conector da conta da pessoa no
Claude ou no ChatGPT: ele continua listado lá, sem funcionar, até ser removido no próprio assistente. A tela avisa e
traz os links para os conectores de cada um. A conexão
também cai sozinha quando a conta é desativada no sistema.

## Variáveis na aba Environment do Dokploy

| Variável | Valor | Para quê |
|---|---|---|
| `MCP_HABILITADO` | `true` | Liga o `/mcp`, o OAuth e as telas de consentimento e de assistentes conectados, para estudantes. Sem ela (ou com outro valor), essas rotas respondem 404 |
| `MCP_EQUIPE_HABILITADO` | `true` | Libera também a equipe interna. Sem ela, só estudantes conectam, e quem da equipe já estava conectado passa a ser recusado. Ligue depois do aval da instituição sobre a LGPD (veja Privacidade) |
| `MCP_ATIVIDADES_HABILITADO` | `true` | Deixa o estudante registrar atividades pelo assistente (ferramenta `registrar_atividade`). Sem ela, o estudante só consulta |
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
menciona a conexão.

Com a equipe é diferente: quem autoriza envia dados de **outras pessoas**, muitas menores de idade, a um serviço de
terceiros. Por isso o recurso tem uma variável própria (`MCP_EQUIPE_HABILITADO`), e o consentimento da equipe avisa
isso e pede uso só para o acompanhamento dos estágios. As respostas levam só o necessário, sem documentos, contatos
nem notas, e cada consulta fica registrada. Antes de ligar a variável, a instituição deve avaliar o uso com o
encarregado de dados (LGPD), de preferência indicando quais assistentes podem ser usados.
