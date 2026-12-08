# Lembretes de atividades

Atualizado em 07/12/2026. Os lembretes rodam no Dokploy, dentro do serviço `relatorio-semanal` do `docker-compose.yml`. Não dependem mais do GitHub Actions nem do `fabrica-runner`.

## Como funciona

- A cada 15 minutos, o serviço procura estudantes com estágio em andamento, não arquivado nem encerrado, há **mais de 5 dias completos** sem registrar ou editar atividades.
- A conta precisa estar ativa e permitir os lembretes em **Meu perfil → E-mails da plataforma**.
- Cada estudante recebe no máximo **um lembrete a cada 7 dias**. Se o SMTP falhar, há nova tentativa após uma hora.
- Registrar ou editar uma atividade reinicia a contagem, mesmo que ela seja retroativa. A validação do supervisor não reinicia.
- Sem atividades, o prazo começa no cadastro; ao iniciar ou desarquivar o estágio, ele recomeça.

## Ligar e desligar

Em **Administração → E-mails automáticos**, marque ou desmarque o lembrete de atividades. Vale já na próxima verificação, sem deploy.

## Configuração de e-mail

É a mesma do relatório semanal. Na aba **Environment** do Dokploy:

```dotenv
APP_URL=https://estagios.seu-dominio.edu.br
SMTP_HOST=smtp.seu-provedor.com
SMTP_PORT=587
SMTP_USER=conta-de-envio@seu-dominio.edu.br
SMTP_PASS=SUA_CREDENCIAL_DE_ENVIO
SMTP_FROM=Controle de Estágio <conta-de-envio@seu-dominio.edu.br>
```

`SMTP_FROM` é opcional. No Gmail/Google Workspace, use uma senha de app. Depois de alterar, faça um novo deploy.

## Conferir sem enviar

No Dokploy, abra o terminal do container `relatorio-semanal` e rode:

```sh
# banco e autenticação SMTP, sem enviar
node src/scripts/lembretesAtividadesJob.js --diagnostico

# só conta quantos estudantes receberiam agora
node src/scripts/lembretesAtividadesJob.js --simular
```

`--enviar` manda mensagens reais a todos os elegíveis; é o que o serviço já faz sozinho.

## Se houver erro

As mensagens aparecem nos logs do serviço `relatorio-semanal`, no Dokploy.

| Mensagem ou sintoma | Como resolver |
| --- | --- |
| `Banco não preparado para lembretes` | Conferir o log do serviço `migrar` e fazer novo deploy. |
| `Configure SMTP_*` ou `Configure APP_URL` | Corrigir a aba **Environment** e fazer novo deploy. |
| `EAUTH`, `535` | Conferir usuário, senha de app e política da organização. |
| `ETIMEDOUT`, `ECONNREFUSED`, erro de DNS | Conferir host, porta e saída de rede da VPS. |
| Há elegíveis, mas nada é enviado | Conferir se o lembrete está ligado em **E-mails automáticos**. |
| `0 estudante(s) elegível(is)` | Normal se ninguém estiver atrasado ou se todos foram lembrados há menos de 7 dias. |
| O SMTP aceitou, mas não chegou | Conferir spam, quarentena e os registros do provedor. |
