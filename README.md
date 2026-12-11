# Controle de Estágio

Sistema de acompanhamento dos estágios dos cursos do IFC Campus Videira, desenvolvido pela Fábrica de Software do campus.

## O que o sistema faz

- **Estudante:** cadastra o estágio, registra as atividades, preenche a autoavaliação e envia o relatório.
- **Supervisor:** valida as horas e avalia o estagiário. Pode ser do campus ou da empresa.
- **Orientador:** aprova o estágio, avalia o relatório, marca a banca e emite a ata.
- **Setor de estágios:** acompanha todos os estágios, cadastra concedentes e supervisores e consulta os indicadores.

O sistema também gera as fichas em PDF e avisa as pessoas por e-mail e pelas notificações. As regras estão em [Como o sistema funciona](docs/funcionamento.md).

## Rodar na sua máquina

Você precisa do [Git](https://git-scm.com/) e do [Docker](https://docs.docker.com/get-docker/) com o Docker Compose.

1. Clone o repositório e crie o seu `.env`. Os valores do exemplo já servem para desenvolver:

   ```bash
   git clone https://github.com/FabSoftwareVideira/fabrica-estagiarios.git
   cd fabrica-estagiarios
   cp .env.sample .env
   ```

2. Suba o sistema:

   ```bash
   docker compose -f docker-compose.dev.yml up -d --build
   ```

3. Crie os dados fictícios:

   ```bash
   docker compose -f docker-compose.dev.yml exec estagiarios-web npm run seed:dev
   ```

4. Abra <http://localhost:3000> e, na tela de login, use **Acessos de desenvolvimento** para entrar com qualquer perfil, sem conta Google.

O servidor reinicia sozinho quando você altera o código. Os e-mails enviados ficam em <http://localhost:8025> e não chegam a ninguém.

As variáveis de ambiente estão explicadas no próprio [.env.sample](.env.sample).

## Contribuir

O código chega à produção em duas etapas: primeiro a branch `homologacao`, publicada num ambiente de testes, depois a `main`, que é a produção. Por isso, toda contribuição parte da `homologacao` e volta para ela.

1. Crie uma branch a partir da `homologacao`:

   ```bash
   git switch homologacao
   git pull
   git switch -c minha-alteracao
   ```

2. Faça a alteração, com testes. O código segue o padrão MVC: rotas em `src/routes`, controllers em `src/controllers`, regras em `src/services`, consultas em `src/models` e telas em `src/views`.
3. Mudou o banco? Crie um novo arquivo numerado em `db/migrations`. Não altere uma migração já publicada.
4. Mudou uma regra do estágio (quem faz o quê, prazos, avisos)? Atualize também o [docs/funcionamento.md](docs/funcionamento.md) e o passo correspondente da tela [Como funciona](src/config/comoFunciona.js).
5. Rode os testes. Eles usam um banco em memória: não mexem nos seus dados e não enviam e-mails.

   ```bash
   docker compose -f docker-compose.dev.yml exec estagiarios-web npm test
   ```

   Sem Docker, com o Node.js 25 instalado: `npm ci` e depois `npm test`.

   Mexeu em tela ou em JavaScript do navegador? Rode também os [testes no navegador](docs/testes-navegador.md) (`npm run test:e2e`), que conferem o comportamento das telas e a acessibilidade.

6. Abra um pull request para a `homologacao`. O GitHub confere:
   - os testes, com cobertura mínima (`npm run test:coverage`);
   - os testes no navegador e a acessibilidade;
   - vulnerabilidades altas ou críticas nos pacotes de produção (`npm audit --omit=dev --audit-level=high`).

Depois do merge, a `homologacao` é publicada sozinha no ambiente de testes. Conferido lá, quem cuida do deploy leva o mesmo commit para a `main` com `git merge --ff-only homologacao`; a produção reconhece que ele já foi testado e não repete os testes. O passo a passo está em [Deploy](docs/deploy.md#levar-da-homologação-para-a-produção).

Toda segunda-feira o Dependabot abre pull requests para a `homologacao` atualizando os pacotes. Eles passam pelas mesmas verificações e seguem o mesmo caminho.

Nunca envie ao repositório senhas, o arquivo `.env` ou dados reais de estudantes. Os arquivos `.env.sample*` são só exemplos.

## Mais documentação

- [Como o sistema funciona](docs/funcionamento.md): papéis, etapas do estágio, fichas, banca e e-mails
- [Deploy](docs/deploy.md): produção e homologação no Dokploy
- [Backup e restauração](docs/backup.md)
- [Assistentes de IA (MCP)](docs/mcp.md): consulta dos estágios pelo Claude e pelo ChatGPT, por estudantes e pela equipe
- [Tour guiado](docs/tour.md): apresentação do sistema no primeiro acesso, por papel
- [Lembretes de atividades](docs/lembretes.md): diagnóstico do envio de e-mails
