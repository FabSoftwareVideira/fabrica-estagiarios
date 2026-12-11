# Deploy

A produção e a homologação rodam na mesma VPS, com [Dokploy](https://dokploy.com), em recursos separados.

| | Produção | Homologação |
|---|---|---|
| Arquivo | `docker-compose.yml` | `docker-compose.homologacao.yml` |
| Variáveis | `.env.sample` | `.env.sample.homologacao` |
| Publica com | tag `v*` no topo da `main` | push na `homologacao` |
| Workflow | `deploy.yml` | `deploy-homologacao.yml` |

O GitHub Actions roda os testes e, se passarem, pede o deploy ao Dokploy. As migrações do banco são aplicadas antes de o sistema subir; se falharem, ele não sobe.

### Variáveis conferidas antes de subir

Antes das migrações, o serviço `migrar` confere as variáveis de ambiente e, se houver migração pendente, guarda um backup do banco ([Antes de atualizar o banco](backup.md#antes-de-atualizar-o-banco)). Se faltar alguma ou o valor estiver errado, o deploy falha, o banco não é tocado e a versão anterior continua no ar. O log do `migrar` no Dokploy lista o que corrigir. O servidor faz a mesma conferência ao iniciar.

São obrigatórias, na produção e na homologação:

- `SESSION_SECRET`, com pelo menos 16 caracteres e diferente dos arquivos de exemplo;
- `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_DB`;
- `APP_URL` com https e sem caminho, por exemplo `https://estagios.exemplo.br`;
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `GOOGLE_CALLBACK_URL`. O retorno precisa ser https, no mesmo endereço da `APP_URL`, terminando em `/auth/google/callback`.

Só na produção, também `SMTP_HOST`, `SMTP_USER` e `SMTP_PASS`; `SMTP_PORT`, se informada, precisa ser um número. As `MCP_*`, se informadas, precisam ser `true` ou `false`.

Senha do banco de exemplo, `APP_URL` com barra no fim e formato errado em `BACKUP_HORA` ou `BACKUP_RETENCAO_DIAS` só geram aviso no log. A lista está em `src/config/conferirAmbiente.js`.

Mudou um serviço no `docker-compose.yml`? Veja se a mudança também vale para a homologação.

## Produção

Configuração, feita uma vez:

1. No Google Cloud, crie uma credencial OAuth do tipo **Aplicativo da Web**, com o retorno `https://<dominio>/auth/google/callback`.
2. No Dokploy, crie um recurso **Docker Compose** com este repositório, a branch `main` e o Compose Path `./docker-compose.yml`. Deixe o *Autodeploy* desligado.
3. Na aba **Environment**, preencha as variáveis explicadas no `.env.sample`. As `DEV_*` não são necessárias.
4. Na aba **Domains**, ligue o domínio ao serviço `fabrica-estagiarios-web`, porta `3000`, com HTTPS.
5. No GitHub, crie os secrets:
   - `DOKPLOY_URL`: endereço do painel
   - `DOKPLOY_API_KEY`: token criado em Settings → Profile do Dokploy
   - `DOKPLOY_COMPOSE_ID`: id do recurso, que aparece na URL dele no painel
6. Ainda no GitHub, em **Variables**, crie `URL_PRODUCAO` com o endereço público, por exemplo `https://estagios.exemplo.br`.

Sem os secrets, o workflow só valida o compose.

Com a `URL_PRODUCAO`, o workflow espera a versão nova entrar no ar. Ele lê o commit no rodapé de `/privacidade` e confere o `/health`. Se a versão não subir em 15 minutos, o workflow falha, e o motivo fica no log do deploy no Dokploy. Um exemplo é o serviço `migrar` barrar uma variável de ambiente. Se um commit mais novo da mesma branch já estiver no ar, a conferência aceita. Sem a variável, o deploy é pedido mas não é conferido.

Para os estudantes consultarem o estágio pelo Claude ou pelo ChatGPT, acrescente `MCP_HABILITADO=true` na aba **Environment** e confira se `APP_URL` é o endereço com HTTPS, sem barra no fim. `MCP_EQUIPE_HABILITADO=true` libera também a equipe do IFC, e `MCP_ATIVIDADES_HABILITADO=true` deixa o estudante registrar atividades pelo assistente. Veja [Assistentes de IA (MCP)](mcp.md).

Alterou a aba **Environment** ou **Domains**? Faça um novo **Deploy**: as mudanças só valem quando os containers são recriados.

## Homologação

Serve para testar antes de publicar:

- banco, imagens, backups e rede interna são próprios;
- nenhum e-mail chega a pessoas reais. O administrador e o setor de estágios veem as mensagens em **Administração > E-mails de teste**;
- uma faixa no topo avisa que é ambiente de testes;
- aceita um backup da produção e troca os dados pessoais ao restaurar.

Quem liga esse comportamento é `HOMOLOGACAO=1`, que já vem no compose. **Nunca defina essa variável na produção.**

Configuração, feita uma vez:

1. Aponte um subdomínio para a VPS.
2. No Google Cloud, crie outra credencial OAuth, com o retorno `https://<subdominio>/auth/google/callback`.
3. No Dokploy, crie outro recurso **Docker Compose** com a branch `homologacao` e o Compose Path `./docker-compose.homologacao.yml`. Deixe o *Autodeploy* desligado.
4. Na aba **Environment**, cole o `.env.sample.homologacao` e preencha com senhas novas, diferentes das da produção.
5. Na aba **Domains**, ligue o subdomínio ao serviço `homologacao-web`, porta `3000`, com HTTPS. O Mailpit não precisa de domínio.
6. No GitHub, crie o secret `DOKPLOY_COMPOSE_ID_HOMOLOGACAO` com o id do recurso e a variável `URL_HOMOLOGACAO` com o endereço público da homologação.

Para usar, envie as alterações para a branch `homologacao`, confira e faça o merge na `main`.

### Levar da homologação para a produção

Leve as alterações para a `main` e publique criando uma tag de versão:

```bash
git checkout main
git merge homologacao
git push origin main          # só atualiza a main; não publica nada
git tag v0.2.2                # próxima versão
git push origin v0.2.2        # testes completos e deploy de produção
```

O push na `main` não publica: **só a tag `v*` publica**, sempre depois dos testes. Passar antes pela homologação é recomendado, mas não obrigatório.

O Dokploy constrói a branch `main`, não a tag. Por isso crie a tag no último commit da `main`: se ela apontar para outro commit, o workflow avisa, e o que entra no ar é a `main`.

Também dá para publicar sem tag nova, disparando o workflow à mão (**Actions › Deploy de produção › Run workflow**) na `main` (por exemplo, para refazer um deploy que falhou por um problema no servidor).

Para que só quem cuida do deploy publique a produção:

- um ruleset de **tags** com o padrão `v*` bloqueia criar, alterar e apagar tags de versão, com bypass só para administradores. Sem ele, qualquer colaborador com acesso de escrita poderia criar uma tag e disparar o deploy, inclusive de um commit com um workflow alterado;
- um ruleset na `main` bloqueia push direto de quem não é administrador;
- no environment `producao`, em **Deployment branches and tags**, deixe só a branch `main` e as tags `v*`.

### Dependências

- **Vulnerabilidades:** o workflow de testes roda `npm audit --omit=dev --audit-level=high`. Uma falha alta ou crítica em pacote usado na produção barra o deploy. Para ver o detalhe, rode o mesmo comando localmente; `npm audit fix` resolve a maioria.
- **Dependabot** (`.github/dependabot.yml`): toda segunda-feira abre PRs para a branch `homologacao` com as atualizações de pacotes npm, Actions e imagem do Docker. As menores vêm agrupadas; as de versão principal, em PR próprio. Os testes rodam no PR; se passarem, junte na `homologacao`, confira lá e leve para a produção como de costume.
- A versão principal do Node (imagem `node:25-alpine` e `node-version` dos workflows) não é atualizada pelo Dependabot: troque as duas juntas.

### Levar os dados da produção

1. Na produção, em **Administração > Backups**, clique em **Fazer backup agora** e baixe o arquivo `.dump`.
2. Na homologação, na mesma tela, use **Importar backup da produção**, clique em **Restaurar** e digite `RESTAURAR`.
3. Apague o arquivo do seu computador: ele tem os dados reais.

Estudantes, supervisores externos, concedentes, documentos e textos são trocados por dados de teste. Professores e servidores do campus mantêm nome e e-mail, para entrarem com a própria conta. O arquivo importado é apagado da VPS no fim; se você não restaurar, exclua-o na lista.

Para testar como estudante ou supervisor externo, use contas Google de teste.

Para começar com dados fictícios, sem backup:

```bash
docker exec <container-web> node src/scripts/seedDev.js
```
