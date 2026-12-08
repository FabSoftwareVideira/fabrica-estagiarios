# Fábrica Template Node.js + Express + PostgreSQL

Template padrão para aplicações Node.js + Express + PostgreSQL com CI/CD via GitHub Actions. Use esse repositório como base para seus projetos, adaptando as rotas, lógica e banco conforme necessário. Siga as instruções abaixo:

> **Nota**: Este template está pronto para ser usado em produção no servidor da Fábrica de Software do IFC Campus Videira.

## Stack

- **Runtime**: Node.js 25
- **Framework**: Express
- **Banco**: PostgreSQL 18.3
- **Container**: Docker (multi-stage: dev + prod)
- **CI/CD**: GitHub Actions → Dokploy

## Início rápido

```bash
# 1. Copiar variáveis de ambiente
cp .env.sample .env
# Edite .env com suas credenciais

# 2. Subir em modo dev (com hot reload)
docker compose -f docker-compose.dev.yml up -d --build

# 3. Acessar
open http://localhost:3000
```

No modo de desenvolvimento, o Docker Compose inicia o Mailpit. Os e-mails enviados pela aplicação são capturados localmente e podem ser vistos em [http://localhost:8025](http://localhost:8025); o serviço SMTP fica acessível apenas pela rede interna do Compose. Os parâmetros do Mailpit vêm das variáveis `DEV_SMTP_*` no `.env` (com padrão seguro `mailpit:1025`) e sobrescrevem as variáveis `SMTP_*`, então credenciais SMTP reais já existentes no `.env` não serão usadas pelo container de desenvolvimento. Mantenha `DEV_SMTP_HOST=mailpit` para que os e-mails de teste não sejam enviados a destinatários reais.

Para preencher o banco de desenvolvimento com dados fictícios, execute `docker compose -f docker-compose.dev.yml exec -T estagiarios-web npm run seed:dev`. O seed idempotente cria 12 estudantes vinculados a três supervisores, um supervisor externo aprovado e três orientadores, além de atividades de exemplo. Na tela de login, abra **Acessos de desenvolvimento** para entrar como estudante (`estudante04@example.test`), supervisor (`supervisora1@example.test`), supervisor externo (`supervisor.externo@example.test`) ou orientador (`orientador1@example.test`). O supervisor externo de teste acompanha os três primeiros estudantes. Essas contas só autenticam em desenvolvimento; os endereços `.test` são fictícios.

Ao aprovar o cadastro do estudante, informe os dias e o horário contínuo planejado para cada dia (até 6 horas). A escala é mostrada no calendário e no formulário de atividades como referência, mas não limita os registros: o estudante pode registrar atividades em qualquer dia, exceto domingo, respeitando o limite de 6 horas por dia.

Todos entram pelo botão do Google na página inicial (o login é só com Google). Quem entra com e-mail fora de `@ifc.edu.br` e sem cadastro segue o caminho do estudante, descrito em [Como o estudante acessa](#como-o-estudante-acessa): não há escolha de perfil. O supervisor externo é cadastrado apenas pelo setor de estágios (ou administrador) em **Administração → Usuários**, com empresa e função, e a conta já nasce liberada; no primeiro login com o Google daquele e-mail ele entra como supervisor. Solicitações pendentes antigas continuam aparecendo para aprovação. Depois do cadastro, o professor pode vincular o supervisor a estudantes; ele verá apenas esses estudantes e poderá validar atividades e preencher a FAC, sem acesso às funções de orientador ou administrador, à FAA, à FAPO, à banca ou à ata. No painel do supervisor, cada supervisionado aparece em um card, com filtro simplificado entre **Em andamento** e **Concluído**; quem cumpriu a carga horária e ainda não tem FAC aparece em um destaque no topo com acesso direto ao preenchimento. As migrações `019_supervisor_externo.sql` e `020_dados_supervisor_externo.sql` são aplicadas automaticamente no modo de desenvolvimento e no deploy.

O supervisor pode registrar o desligamento antes da banca, sem exigir fichas, e deve comunicar o estudante fora do sistema. Uma banca agendada é cancelada e os participantes devem ser avisados por outro meio; se a banca já foi realizada, não há desligamento. O histórico é preservado e o orientador ou a gestão pode cadastrar um novo estágio em outro local, mesmo antes de resolver o aproveitamento das horas. Se o estudante quiser aproveitar as horas validadas, solicita na aba **Fichas**, imprime a ficha de acompanhamento e obtém a assinatura do supervisor em todas as páginas. O orientador ou a gestão confirma o recebimento da ficha assinada; só então essas horas entram na carga horária. Atividades pendentes não são aproveitadas. FAA, FAC, FAPO e ata não são exigidas no desligamento; as avaliações e a banca referem-se ao estágio final. A migração `030_desligamentos.sql` é aplicada automaticamente no desenvolvimento e no deploy.

Enquanto o estudante não iniciar outro estágio, o supervisor anterior pode reverter o desligamento pelo painel. As atividades, fichas e escala anteriores são restauradas; uma banca cancelada permanece cancelada. Para desligamentos registrados antes da migração `031_reversao_desligamento.sql`, a escala não foi preservada e precisa ser informada novamente pelo orientador ou pela gestão. A migração é aplicada automaticamente no desenvolvimento e no deploy.

Administradores gerenciam estudantes, professores e supervisores externos em **Administração → Usuários** (`/professor/usuarios`): podem cadastrar contas por tipo, ativar/desativar contas, promover professores a administrador e excluir contas sem vínculos associados. A lista tem busca, filtros, ordenação e paginação; o cadastro fica em uma tela separada. Solicitações de supervisores externos aparecem em destaque e podem ser aprovadas por um orientador, administrador ou outro supervisor já aprovado. E-mails são únicos sem diferenciar maiúsculas de minúsculas. A desativação preserva os dados, bloqueia novos logins e invalida sessões abertas na próxima requisição. As migrações `021_gerenciamento_usuarios.sql` e `022_email_unico_case_insensitive.sql` são aplicadas automaticamente no desenvolvimento e no deploy.

## Login com Google

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto, configure a tela de consentimento OAuth e crie um cliente OAuth do tipo **Aplicativo da Web**.
2. Adicione `http://localhost:3000/auth/google/callback` como URI de redirecionamento autorizado.
3. Preencha no `.env`:

```env
GOOGLE_CLIENT_ID=seu-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=seu-client-secret
GOOGLE_CALLBACK_URL=http://localhost:3000/auth/google/callback
```

Em produção, use a URL HTTPS pública da aplicação em `GOOGLE_CALLBACK_URL` e cadastre exatamente essa mesma URL no Google Cloud Console. Em um banco já existente, aplique `db/migrations/002_google_id.sql` antes do primeiro login com Google.

## Relatório semanal por e-mail

O administrador configura o envio em **Administração → Relatório semanal por e-mail**. É possível habilitar/desabilitar e escolher o dia e horário, ou usar **Enviar resumo agora**. A tela lista os supervisores com estudantes ativos e quantos alunos cada um possui. Cada professor pode desativar o recebimento no próprio perfil. O envio automático começa desabilitado.

O serviço `relatorio-semanal` do Compose de produção verifica a programação a cada 15 minutos, e o script envia no dia/horário configurados pelo administrador (fuso `America/Sao_Paulo`). O envio manual ignora a programação automática, mas respeita as preferências dos professores. Em ambos os casos, sai uma única mensagem para o endereço SMTP configurado, com os supervisores elegíveis em cópia oculta (BCC). O conteúdo é consolidado e agrupa os estudantes por supervisor. Não entram os estudantes que já cumpriram a carga horária com horas validadas, os desligados, os arquivados e as contas desativadas; a tela de destinatários usa a mesma regra do envio. O resumo mostra as horas registradas e as atividades preenchidas nos últimos 7 dias; as horas incluem atividades pendentes de validação e excluem atividades invalidadas. Cada aluno tem um link para os detalhes na aplicação.

O mesmo serviço também roda `src/scripts/avisarPrazoBanca.js` (ou `npm run email:banca-prazo`): depois de cumprir as horas, o estudante tem 60 dias para apresentar à banca. Quando passam 30 dias do término sem banca marcada e sem o estágio encerrado, estudante e orientador recebem um e-mail, uma vez por estágio. O Acompanhamento mostra, como pendência, há quantos dias o estudante terminou as horas e se o prazo de 60 dias já venceu.

A tela **Indicadores** (`/professor/indicadores`), do administrador e do setor de estágios, fica separada do Acompanhamento para não pesar o carregamento: cada aba (Hoje, Fluxo, Ritmo das horas, Supervisão, Empresas e Resultados) calcula só os próprios dados, com filtro por curso e período, e cada tabela pode ser baixada em planilha (CSV).

O serviço `migrar` do Compose de produção aplica automaticamente as migrações pendentes em ordem, usando `src/scripts/runMigrations.js`, antes de iniciar o container web. O histórico fica registrado na tabela `schema_migrations`. Na primeira execução em bancos legados, o runner verifica se o schema já está no estado esperado até a migração 010 e registra esse baseline; caso não esteja, o deploy para com uma mensagem de erro em vez de presumir e pular migrações antigas. Em instalações novas, `db/init.sql` cria a estrutura atual e o runner aplica e registra as migrações recentes de forma idempotente.

Em desenvolvimento, `npm run dev` aplica automaticamente as migrações pendentes antes de iniciar o servidor. Para aplicar sem reiniciar a aplicação, execute `docker exec fabrica-estagiarios-dev-web node src/scripts/runMigrations.js`.

Adicione estas variáveis na aba **Environment** do Dokploy:

```env
APP_URL=https://seu-dominio
SMTP_HOST=smtp.seu-provedor.com
SMTP_PORT=587
SMTP_USER=usuario-smtp
SMTP_PASS=senha-smtp
SMTP_FROM=Fábrica de Estagiários <nao-responda@seu-dominio>
```

`SMTP_FROM` é opcional e, se omitido, usa `SMTP_USER` como remetente. O serviço de relatório roda no Compose do Dokploy e envia os e-mails após a implantação da nova versão da aplicação.

Para Gmail/Google Workspace, use `smtp.gmail.com`, porta `587`, o endereço completo da conta em `SMTP_USER` e uma **senha de app** em `SMTP_PASS` (não a senha normal da conta). Se o Google mostrar os 16 caracteres em grupos separados por espaços, o serviço remove esses espaços automaticamente. Após alterar a aba **Environment** do Dokploy, faça um novo deploy para recriar o container com as credenciais atualizadas.

Para produção, atualize a aba **Environment** do Dokploy e faça o deploy para que os containers recebam as novas variáveis de SMTP e `APP_URL`. Depois da migração e do deploy, entre com a conta admin, configure o dia/horário e habilite os envios.

## Estrutura

O sistema segue o padrão MVC, com uma camada de serviços:

```
├── src/
│   ├── app.js           # Express: segurança, sessão e montagem das rotas
│   ├── server.js        # Entrada do processo
│   ├── routes/          # Só endereço → guardas → controller (professor/ separado por assunto)
│   ├── middleware/      # Guardas: login, papéis, vínculo com o estudante, origem, cabeçalhos
│   ├── controllers/     # Lê a requisição, chama models e services e responde
│   │   ├── professor/   #   área /professor
│   │   ├── aluno/       #   área /aluno
│   │   └── conta/       #   login com Google, perfil e supervisor pendente
│   ├── services/        # Regras de negócio, PDFs, e-mails e backups
│   ├── models/          # Consultas ao PostgreSQL
│   ├── utils/           # Funções de validação e formatação
│   ├── views/           # Telas EJS; partes em partials/
│   ├── public/          # CSS e JS do navegador, um arquivo por assunto
│   ├── config/          # Banco, cursos, papéis e constantes
│   └── scripts/         # Migrações e jobs de e-mail
├── db/                  # init.sql e migrações
├── tests/               # Testes unitários e de integração
├── Dockerfile           # Multi-stage: dev | deps | prod
├── docker-compose.dev.yml  # Desenvolvimento
├── docker-compose.homologacao.yml # Homologação (Dokploy)
└── docker-compose.yml      # Produção (Dokploy)
```

Para uma tela nova: a rota vai em `routes/`, com o guarda de acesso na própria linha; o código, no controller do assunto; o SQL, no model. As folhas de estilo são listadas, em ordem, em `views/partials/estilos.ejs`, e os scripts, em `views/partials/footer.ejs`.

## Endpoints

| Método | Rota         | Descrição                          |
| ------ | ------------ | ---------------------------------- |
| GET    | `/`          | Página inicial (HTML)              |
| GET    | `/health`    | Health check com status do banco   |
| GET    | `/api/hello` | Exemplo de rota com query no banco |

## Adaptar para novo projeto

1. Renomeie o nome do projeto:
   - `name` em `package.json`
   - `name` em `docker-compose.yml`, `docker-compose.homologacao.yml` e `docker-compose.dev.yml`
2. Atualize o workflow `deploy.yml` e configure os secrets do Dokploy no GitHub.

---

## Deploy no Dokploy

A produção é implantada exclusivamente em uma VPS com [Dokploy](https://dokploy.com), usando `docker-compose.yml` e o workflow `deploy.yml`.

Diferenças do `docker-compose.yml`:

- **Sem porta publicada e sem a rede `fabrica-network`.** Só o serviço web entra na rede `dokploy-network`, por onde o Traefik do Dokploy o alcança; o banco fica só na rede interna do projeto.
- **Migrações dentro do compose**: o serviço `migrar` roda `runMigrations.js` a cada deploy, depois que o banco está saudável; o web só sobe se as migrações terminarem sem erro.
- **E-mails agendados dentro do compose**: o serviço `relatorio-semanal` verifica a cada 15 minutos o relatório semanal, o prazo da banca e os lembretes de atividades.
- **Sem `container_name`**: o Dokploy nomeia os containers.

Configuração no Dokploy (uma vez):

1. Crie um recurso **Docker Compose** apontando para este repositório, com **Compose Path** `./docker-compose.yml`. Deixe o *Autodeploy* desligado: quem dispara o deploy é o GitHub Actions, nas tags `v*`.
2. Na aba **Environment**, cole as variáveis de produção (banco, sessão, login com Google, `APP_URL` e `SMTP_*`). `POSTGRES_HOST` pode ficar como está: o compose usa sempre o serviço `fabrica-estagiarios-db`. Se o domínio mudar, atualize `APP_URL` e `GOOGLE_CALLBACK_URL` e cadastre o novo endereço de retorno no Google Cloud.
3. Na aba **Domains**, adicione o domínio para o serviço `fabrica-estagiarios-web`, porta `3000`, com HTTPS.
4. No GitHub, crie os secrets `DOKPLOY_URL`, `DOKPLOY_API_KEY` (token em Settings → Profile do Dokploy) e `DOKPLOY_COMPOSE_ID` (o id do recurso, na URL dele no painel). Sem eles, o workflow `deploy.yml` só valida o compose.

Para importar um backup existente, siga "Trazer os dados da VPS antiga" em "Backup e restauração", abaixo.

## Homologação

Um segundo ambiente na mesma VPS, para testar antes de publicar. Fica em outro recurso do Dokploy, com o próprio arquivo `docker-compose.homologacao.yml`:

- imagens, banco, backups e rede interna são próprios: nada se mistura com a produção;
- todos os e-mails vão para o Mailpit, e as variáveis `SMTP_*` são ignoradas: nenhuma mensagem chega a pessoas reais. O administrador e o setor de estágios veem as mensagens em **Administração > E-mails de teste**;
- uma faixa no topo avisa que é ambiente de testes, e os buscadores são orientados a não indexar;
- **Administração > Backups** aceita o arquivo de backup da produção e anonimiza os dados ao restaurar.

Quem liga esse comportamento é `HOMOLOGACAO=1`, que já vem no `docker-compose.homologacao.yml`. **Nunca defina essa variável na produção.** Ao mudar um serviço no `docker-compose.yml`, veja se a mudança também vale para a homologação.

### Configurar (uma vez)

1. No DNS, aponte um subdomínio para a VPS.
2. No Google Cloud, crie uma credencial OAuth com o retorno `https://<subdominio>/auth/google/callback`.
3. Crie a branch `homologacao` a partir da `main` e envie para o GitHub.
4. No Dokploy, crie outro recurso **Docker Compose** com este repositório, a branch `homologacao`, o Compose Path `./docker-compose.homologacao.yml` e o *Autodeploy* desligado.
5. Na aba **Environment** do novo recurso, cole o conteúdo de `.env.sample.homologacao` e preencha, com senhas diferentes das da produção.
6. Na aba **Domains**: o subdomínio para `homologacao-web`, porta `3000`, com HTTPS. O Mailpit não precisa de domínio.
7. No GitHub, crie o secret `DOKPLOY_COMPOSE_ID_HOMOLOGACAO` com o id do novo recurso.

Para usar: envie as alterações para a branch `homologacao` (o workflow `deploy-homologacao.yml` testa e publica), confira e faça o merge na `main`.

### Levar os dados da produção

1. Na produção: **Administração > Backups > Fazer backup agora** e baixe o arquivo `.dump`.
2. Na homologação: **Administração > Backups > Importar backup da produção**, envie o arquivo, clique em **Restaurar** e digite `RESTAURAR`.
3. Se o sistema pedir, entre de novo. Apague do computador o arquivo baixado: ele tem os dados reais.

A troca dos dados (`src/services/anonimizacao.js`) acontece na mesma transação da restauração, e o arquivo importado é apagado da VPS no fim. Se você enviar um arquivo e não restaurar, exclua-o na lista. Ficam como na produção os nomes e e-mails de professores e servidores do campus, para entrarem com a própria conta. Para testar como estudante ou supervisor externo, use contas Google de teste. O `restaurar.sh` é bloqueado na homologação, porque não anonimiza.

Sem backup, dá para começar com dados fictícios: `docker exec <container-web> node src/scripts/seedDev.js`.

## Backup e restauração

**Pela tela (só administrador):** em Administração > Backups, o administrador vê os backups, faz um backup agora, baixa, exclui e restaura um backup. A restauração confere o arquivo do mesmo jeito que o `restaurar.sh`, guarda antes um backup "antes-da-restauracao", recria o banco numa única transação, mantém quem está conectado e aplica as migrações pendentes (não precisa de novo deploy). Para isso, o app usa a mesma pasta de backups (`BACKUP_DIR=/backups`, montada também no serviço web) e tem o cliente do PostgreSQL na imagem, na mesma versão do banco (`PG_CLIENT_VERSION`, 16 em produção).

No Dokploy, o serviço `backup` do `docker-compose.yml` faz um backup do banco por dia numa pasta da VPS: `/srv/fabrica-estagiarios/backups` (configurável por `BACKUP_HOST_DIR`). Os scripts ficam em `deploy/backup/` e vão dentro da imagem do serviço.

- **Pasta**: criada automaticamente a cada deploy, se não existir. O serviço `preparar-pasta-backup` passa a pasta para o usuário do container de backup (UID/GID 70, o usuário `postgres` da imagem), que não roda como root.
- **Quando**: todo dia a partir de `BACKUP_HORA` (Brasília, padrão `03:00`). Se o container estava parado no horário, o backup do dia sai assim que ele volta; uma falha é tentada de novo em 30 minutos.
- **Como**: `pg_dump` em formato custom, conferido com `pg_restore --list`, com um `.sha256` ao lado. Nomes no formato `estagiarios_diario_2026-11-10_030000.dump`.
- **Retenção**: os diários ficam `BACKUP_RETENCAO_DIAS` dias (padrão 14). Backups manuais, os feitos antes de uma restauração e os arquivos trazidos de fora não são apagados automaticamente.
- **Alerta**: o container fica *unhealthy* no Dokploy se o último backup bem-sucedido tiver mais de 26 horas.

Variáveis opcionais na aba **Environment** do Dokploy:

```env
BACKUP_HOST_DIR=/srv/fabrica-estagiarios/backups
BACKUP_HORA=03:00
BACKUP_RETENCAO_DIAS=14
```

Os backups ficam na mesma VPS do banco: protegem contra erro humano e dados corrompidos, mas não contra a perda da VPS. Copie a pasta para outro lugar de tempos em tempos (por exemplo, com `rsync` ou `scp`).

### Comandos

Os comandos rodam no terminal da VPS nova. O container de backup se chama `<recurso>-backup-1` (por exemplo, `fabrica-estagiarios-5rloou-backup-1`):

```bash
docker ps --filter "name=backup" --format "{{.Names}}"
```

Backup manual (por exemplo, antes de uma mudança arriscada):

```bash
docker exec <container-backup> sh /opt/backup/backup.sh manual
```

Listar os backups:

```bash
docker exec <container-backup> sh /opt/backup/restaurar.sh
```

Restaurar (pede para digitar `RESTAURAR`):

```bash
docker exec -it <container-backup> sh /opt/backup/restaurar.sh estagiarios_diario_2026-11-10_030000.dump
```

Antes de tocar no banco, a restauração confere o arquivo e recusa, sem alterar nada, arquivos vazios, corrompidos (SHA-256), ilegíveis para o `pg_restore` ou sem as tabelas deste sistema. Depois, guarda um backup `antes-da-restauracao` do estado atual (para desfazer), encerra as conexões e recria o banco numa única transação: se algo falhar, nada muda. Ao terminar, mostra quantos usuários e estagiários ficaram no banco.

**Depois de restaurar, faça um novo Deploy no Dokploy**: o serviço `migrar` atualiza o banco caso o backup seja de uma versão anterior do sistema.

### Trazer os dados da VPS antiga

1. Na VPS antiga, gere o dump. O `sh -c '...'` faz as variáveis serem lidas dentro do container:

   ```bash
   docker exec fabrica-estagiarios-db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > estagiarios-vps-antiga.dump
   ```

2. Confira que o arquivo não está vazio e é um dump do PostgreSQL. O tamanho deve ser de dezenas de KB ou mais, e o segundo comando deve mostrar `PGDMP`:

   ```bash
   ls -lh estagiarios-vps-antiga.dump
   ```

   ```bash
   head -c 5 estagiarios-vps-antiga.dump; echo
   ```

3. Envie para a VPS nova:

   ```bash
   scp estagiarios-vps-antiga.dump usuario@IP-DA-VPS-NOVA:/tmp/
   ```

4. Na VPS nova, coloque o arquivo na pasta de backups (ela pertence ao usuário do container, por isso o `sudo`):

   ```bash
   sudo cp /tmp/estagiarios-vps-antiga.dump /srv/fabrica-estagiarios/backups/
   ```

   ```bash
   sudo chmod 644 /srv/fabrica-estagiarios/backups/estagiarios-vps-antiga.dump
   ```

5. Restaure e, em seguida, faça um novo Deploy no Dokploy:

   ```bash
   docker exec -it <container-backup> sh /opt/backup/restaurar.sh estagiarios-vps-antiga.dump
   ```

Se a VPS antiga continuar recebendo uso depois do dump, o que for gravado lá depois não vem junto. Para a migração definitiva, pare o site antigo antes do passo 1 (`docker stop fabrica-estagiarios-web`).

## Relatório descritivo de estágio

- Depois que as horas são validadas, o estudante faz o relatório em **Fichas → Relatório de estágio**: envia o PDF preenchido no modelo do curso (até 10 MB) ou, no Curso Técnico em Informática, escreve no próprio sistema (empresa, atividades e considerações finais, conforme o modelo). O PDF do relatório escrito é gerado com o brasão, a identificação do IFC Campus Videira e o título do modelo.
- O relatório escrito é preenchido em etapas (dados do estágio, empresa, atividades, considerações finais e revisão), com o rascunho salvo a cada etapa. Nome, matrícula, orientador, supervisor, empresa, período e carga horária vêm do cadastro; as atividades começam sugeridas a partir dos registros validados do diário (uma por mês, com período, horas e descrições), e a revisão mostra o que falta antes de liberar o envio.
- Ao enviar, o orientador recebe um e-mail para avaliar. Ele aprova ou devolve com parecer (obrigatório para devolver); o estudante é avisado por e-mail nos dois casos e, se devolvido, ajusta e envia de novo. O histórico fica registrado.
- O relatório aprovado vai anexado aos convites da banca (agendamento e remarcação). Se a banca já estiver marcada quando o orientador aprovar, os participantes recebem o relatório na hora.
- Os avisos podem ser desligados em **E-mails automáticos** (tipo “Relatório de estágio”). O Acompanhamento mostra como pendência o relatório não enviado, aguardando avaliação ou devolvido.
- Cursos que podem escrever no sistema: `src/config/relatorio.js`. Migração: `db/migrations/037_relatorio_estagio.sql` (os arquivos ficam no banco e entram nos backups).

## Encerramento do estágio e ata da banca (FARE)

- O orientador abre **Fichas** no menu, preenche a FAPO e a ata da banca (média da FAC salva pelo supervisor, ou nota da ficha em papel, notas N1/N2/N3 de cada critério, avaliadores, resultado e comentários).
- A nota final é a soma de (nota x peso) dividida por 10. A FAA vem da ficha do aluno (ou é digitada se o aluno não preencheu) e a FAPO vem da ficha salva.
- Ao **concluir o estágio** (`alunos.encerrado_em`), o aluno não registra mais atividades nem altera a FAA, e o supervisor não valida mais horas: só é possível consultar e imprimir. O orientador (ou admin) pode **reabrir** o estágio.
- **Ata no SIPAC**: concluída a ata no sistema, o orientador a imprime, colhe a assinatura dos membros da banca e envia ao setor de estágios pelo SIPAC (fora do sistema). Até o setor registrar o recebimento, o estágio fica na etapa **Aguardando ata no SIPAC**. O servidor do setor (ou admin) marca a ata como recebida na página do estudante, com o número do documento no SIPAC (opcional), ou pelo atalho no Acompanhamento. Isso conclui o processo, e o registro pode ser desfeito. Reabrir o estágio também desfaz o recebimento. Migração: `db/migrations/038_ata_sipac.sql`; estágios já encerrados antes dela contam como recebidos.
- Migração: `db/migrations/014_ata_banca.sql` (coluna `encerrado_em` e tabela `fares`). O modelo do PDF fica em `docs/FARE - Avaliação-Estágio-Ata-Banca-.pdf`.

## Lembretes de atividades para estudantes

O serviço `relatorio-semanal` do Compose de produção verifica os atrasos a cada 15 minutos. Para ligar ou desligar o envio, use **Administração → E-mails automáticos**. Veja o [guia dos lembretes](CONFIGURAR-LEMBRETES.md) para conferir o SMTP sem enviar mensagens.

A implementação identifica estudantes com conta ativa e estágio em andamento, não arquivado e não encerrado, que passam **mais de 5 dias completos** sem registrar ou atualizar atividades. Respeita a preferência de e-mail do estudante e reutiliza o serviço SMTP e as variáveis `APP_URL`/`SMTP_*` do resumo semanal.

O prazo considera a data do registro/alteração, mesmo para atividades retroativas. Validações do supervisor não reiniciam a contagem. Para alunos sem atividades, considera-se o cadastro; ao sair da lista de espera ou desarquivar um estágio em andamento, o prazo recomeça. Na migração de dados existentes, usa-se o registro mais recente disponível (ou a criação do aluno); não há histórico de edições anterior à migração.

Cada estudante recebe no máximo um lembrete a cada **7 dias**, enquanto continuar elegível. A mensagem inclui nome, matrícula, empresa, supervisor, orientador e carga horária conforme disponíveis, além do link para registrar atividades e horas. Um lock no PostgreSQL impede execuções simultâneas. O intervalo é reservado antes do SMTP para evitar duplicação se o processo parar após a aceitação; em falhas explícitas de SMTP, a tentativa é adiada por uma hora. Uma interrupção durante o envio pode adiar esse lembrete até a próxima janela de sete dias.

O executor verifica o schema necessário, incluindo as migrações 016, 021 e 025, antes de processar lembretes. `npm run email:reminders:check` verifica banco e conexão/autenticação SMTP, sem enviar. `npm run email:reminders:dry-run` apenas conta elegíveis, sem SMTP nem alterações no banco. `npm run email:reminders` **envia e-mails reais** para todos os elegíveis.

## Alto contraste

A interface usa sempre o tema claro. O botão "Alto contraste" na barra superior alterna o modo de alto contraste em todas as páginas; a escolha é salva em `localStorage` (chave `contraste`) e reaplicada nas próximas visitas.

## Papéis

Estudantes e supervisores externos têm um papel só. As contas internas (`@ifc.edu.br`) podem acumular papéis, definidos pelo administrador em **Administração → Usuários e papéis**. O botão de lápis na linha da pessoa abre a tela de edição, onde o administrador altera nome, e-mail e os dados do tipo de conta (matrícula e curso do estudante, papéis da conta interna, empresa e função do supervisor externo). Um professor pode ser orientador e supervisor ao mesmo tempo:

| Papel | O que permite |
|---|---|
| Administrador | Gerencia usuários e papéis e vê todos os estágios. |
| Servidor (setor de estágios) | Acompanha todos os estagiários pelo **Acompanhamento dos estágios**, que é a tela inicial de quem tem esse papel. |
| Orientador | Pode ser orientador de estudantes e avaliador de bancas. |
| Supervisor | Pode ser supervisor de estudantes e validar atividades. |

Todo `@ifc.edu.br` entra, no primeiro acesso, como orientador e supervisor (o e-mail não distingue professor de técnico); o administrador ajusta depois, ou cadastra a conta já como "Servidor (setor de estágios)". Quem é só servidor não vê a tela **Alunos**: a lista de estudantes dele fica no próprio acompanhamento. Um papel não pode ser retirado enquanto a pessoa tiver estudantes ou bancas em aberto nele, ninguém altera os próprios papéis e é obrigatório manter ao menos um.

No banco, administrador é `professores.cargo = 'admin'` e os demais papéis ficam em `papel_servidor`, `papel_orientador` e `papel_supervisor` (migrações `026_papel_servidor.sql` e `027_papeis_multiplos.sql`); as regras estão em `src/config/papeis.js`. Em desenvolvimento, a tela de login tem o atalho "Entrar como Servidor".

## Como o estudante acessa

| Situação | O que vê |
| --- | --- |
| Entrou com um e-mail sem cadastro | Só o formulário do estágio (`/cadastro`). Nenhuma conta é criada ainda |
| Enviou o formulário | Só "Seu cadastro está em análise" (`/aluno/aguardando`), o próprio cadastro, para corrigir, e o perfil |
| Estágio aprovado | Painel, atividades e fichas |
| Desligado de um estágio aprovado | Continua com o painel e o histórico, e cadastra o novo estágio |

No formulário, o estudante informa os próprios dados, o orientador, a concedente, o supervisor e os horários. Concedente e supervisor são escolhidos da lista; se faltarem, ele salva o rascunho e pede o cadastro ao setor. Os rascunhos de quem ainda não tem conta ficam em `cadastros_rascunhos` (migração `041_cadastro_estudante.sql`), por e-mail, e os parados há mais de 180 dias são apagados quando alguém salva outro.

Aprovam o estágio o orientador escolhido (só as solicitações que o indicam), o setor de estágios e o administrador. O orientador recebe um e-mail quando a solicitação chega ou quando o estudante troca de orientador (pode ser desligado em **E-mails automáticos**) e vê um destaque em **Estagiários**. O setor e o administrador não recebem e-mail: veem um contador em **Inclusão de estágios** e um aviso no **Acompanhamento** e na **Administração**.

## Inclusão de estágios (setor de estágios)

O setor de estágios costuma ser o primeiro contato do estudante. Quem tem o papel de servidor vê **Inclusão de estágios** no menu (o administrador chega pelo botão "Incluir estágio" do Acompanhamento). O fluxo tem cinco etapas:

1. **Estagiário**: escolher um estudante da lista de espera ou cadastrar um novo (nome, e-mail, matrícula opcional e curso). Para o novo, a conta é criada na conclusão; ele entra depois com a conta Google desse e-mail.
2. **Responsáveis**: orientador (obrigatório) e supervisor (opcional).
3. **Estágio**: empresa e carga horária.
4. **Horários**: dias e horários de trabalho.
5. **Revisão**: resumo e "Concluir inclusão", que deixa o estágio em andamento, como a aprovação de cadastro.

"Salvar rascunho" grava o formulário como está, em qualquer etapa; a lista de rascunhos fica em **Inclusão de estágios**, e qualquer pessoa do setor pode continuar de onde parou. Ao concluir, o rascunho é apagado. Os rascunhos ficam na tabela `estagios_rascunhos` (migração `029_rascunhos_inclusao_estagio.sql`).

## Acompanhamento (administrador e servidor)

Em **Administração → Acompanhamento dos estágios** (ou no menu **Acompanhamento**, para o servidor; `/professor/acompanhamento`), o administrador ou o servidor vê quantos estudantes estão em cada etapa (lista de espera, em andamento, aguardando banca, aguardando ata no SIPAC, encerrado), a distribuição por curso e a lista de estudantes com etapa, horas e pendências (cadastro a aprovar, sem orientador ou supervisor, mais de 5 dias sem registrar, horas aguardando validação, banca não agendada, curso não informado). Estágios arquivados e contas desativadas não entram.

## Agenda de bancas

Quem tem o papel de orientador vê **Agenda de bancas** no menu. Só o orientador do estagiário marca, remarca ou cancela a banca; os demais professores, servidores e administradores apenas consultam. A banca só pode ser agendada depois que o **relatório de estágio** do estudante for aprovado pelo orientador. Até lá, a agenda lista o estudante em "Aguardando o relatório" e a tela de agendamento leva à avaliação do relatório. Uma banca já marcada pode ser remarcada. No passo dos avaliadores, o orientador pode marcar **Convidar o supervisor**: o supervisor do estagiário recebe o convite (como participante opcional no `banca.ics`), mas não é avaliador. A escolha fica em `bancas.convidar_supervisor` (migração `028_banca_convite_supervisor.sql`).

## Avisos e convites da banca

Ao agendar, remarcar ou cancelar uma banca, o sistema envia um e-mail ao orientador, aos dois avaliadores e ao estudante, com um convite de calendário (`banca.ics`) anexado. Gmail/Google Agenda, Outlook e Apple Mail oferecem "Adicionar à agenda"; remarcar atualiza o mesmo evento e cancelar o remove. Quem é substituído na banca recebe o cancelamento. O envio usa o mesmo SMTP do relatório semanal (`SMTP_*` e `APP_URL`); se o e-mail falhar, o agendamento é mantido e a tela avisa que os participantes não foram notificados.

Cada pessoa escolhe em **Meu perfil → E-mails da plataforma** o que quer receber: avisos de banca (todos), resumo semanal (professores) e lembretes de atividades (estudantes). Quem desativa os avisos de banca fica fora do e-mail e do convite, mas continua vendo a banca no sistema. As preferências ficam em `usuarios.receber_email_bancas` e `usuarios.receber_lembretes_atividades` (migração `025_preferencias_email.sql`), ligadas por padrão.

No painel do professor, o cartão **Suas próximas bancas** lista as bancas em que ele é orientador ou avaliador, e a agenda tem o filtro **Somente as minhas**.

## Avaliação do supervisor (FAC)

O supervisor não informa local e data da assinatura: a FAC sai com **Videira** e a data em que a avaliação é salva. Enquanto o supervisor preenche, a tela mostra a média (parcial até as dez notas estarem preenchidas), fixa no rodapé da seção de notas.

Após o estudante cumprir as horas, o supervisor vinculado acessa **Fichas → Avaliações dos meus supervisionados** ou **Aluno → Fichas → FAC**. O formulário segue o modelo `docs/Ficha-de-Avaliacao-do-Estagiario-pela-Concedente.pdf`: dados do estágio (empresa/entidade com até 60 caracteres e período com até 35), curso, dez critérios de 0 a 10 com até duas casas decimais, atividades e comentários (até 300 caracteres cada), local e data. A média é calculada com uma casa decimal e usada automaticamente na ata; a nota manual continua disponível para fichas em papel quando não há FAC salva.

Somente o supervisor vinculado pode alterar a FAC, enquanto o estágio estiver aberto, não arquivado e a ata da banca não tiver sido emitida. O aluno pode baixar sua própria ficha; orientador e administrador podem consultá-la e emitir o PDF. Após o encerramento, a ficha fica disponível para consulta/impressão. O PDF preserva os campos para assinaturas e ciência, e textos extensos continuam em anexo. A nota da FAC na ata encerrada mantém o valor salvo no encerramento.

Aplicar a migração `017_ficha_supervisor.sql`. O modelo PDF deve acompanhar a versão implantada. O agendamento da banca permanece como melhoria futura em [docs/atualizacoes-futuras.md](docs/atualizacoes-futuras.md).

## Privacidade (LGPD)

A página pública `/privacidade` explica quais dados pessoais o sistema trata, para quê, com quem são compartilhados, por quanto tempo ficam guardados e como exercer os direitos da LGPD. Ela é acessível pelo rodapé de todas as telas e por uma linha discreta sob o botão de login.

Não há banner de consentimento de cookies: o sistema usa só o cookie de sessão (`connect.sid`, essencial, criado no login) e guarda a preferência de alto contraste no próprio navegador. Se um dia forem adicionados cookies de análise de audiência ou de terceiros, será preciso pedir consentimento antes de ativá-los e atualizar a página.

Antes de publicar uma mudança no tratamento de dados, atualize a página e a data de "Última atualização" em `src/views/privacidade.ejs`.

## Testes

Execute `npm ci` e `npm test`. Para ver a cobertura, use `npm run test:coverage`: o comando falha se a cobertura cair abaixo de 90% das linhas e funções ou 80% das ramificações.

Os testes não precisam de banco instalado: usam um PostgreSQL em memória (PGlite) com o schema completo (`db/init.sql` e as migrações). Nenhum e-mail real é enviado e o login com o Google é simulado.

- `tests/unit/`: regras puras (datas, horário de trabalho, cálculo da ata, papéis, FAC, configuração de e-mail) e a geração de cada PDF a partir dos modelos em `docs/`.
- `tests/*.integration.test.js`: a aplicação de verdade respondendo a requisições HTTP. Há um arquivo para cada área: estagiário (cadastro, atividades e fichas), orientador e supervisor (FAPO, ata da banca, validação de horas), administração (contas, papéis, arquivamento, relatório semanal), conta (Google, perfil, login de desenvolvimento) e bancas.
- `tests/relatorio-semanal.test.js`: o agendamento do resumo semanal, com o relógio fixado.
- `tests/helpers/ambiente.js`: monta o banco em memória, as mesmas rotas de `src/app.js`, um elenco fixo de pessoas e estágios e uma sessão por pessoa. Use `criarAmbiente()` em novos testes de integração.

No GitHub Actions, o workflow `testes.yml` roda `npm ci` e `npm run test:coverage` (Node 25, a mesma versão da imagem de produção). O workflow `deploy.yml` só solicita o deploy ao Dokploy depois que os testes passam. Em pull requests, os testes rodam sozinhos, para conferir antes de juntar na `main`.
