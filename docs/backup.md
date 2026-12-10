# Backup e restauração

## Pela tela

Em **Administração > Backups**, o administrador faz um backup na hora, baixa, exclui e restaura. Não é preciso novo deploy depois de restaurar por aqui.

## Backup diário

O serviço `backup` do `docker-compose.yml` salva o banco todo dia, a partir das 3h, em `/srv/fabrica-estagiarios/backups`, na VPS.

- Os diários ficam 14 dias. Os manuais e os feitos antes de uma restauração ou de uma atualização do banco não são apagados sozinhos.
- Se o container estava parado no horário, o backup sai quando ele volta. Uma falha é tentada de novo em 30 minutos.
- O container fica *unhealthy* no Dokploy se o último backup tiver mais de 26 horas.
- Pasta, horário e dias guardados mudam nas variáveis `BACKUP_*`, explicadas no `.env.sample`.

Os backups ficam na mesma VPS do banco. **Copie a pasta para outro lugar de tempos em tempos**, para não perder tudo se a VPS falhar.

## Antes de atualizar o banco

Em todo deploy, o serviço `migrar` confere se há migrações pendentes. Se houver, ele guarda um backup `antes-da-migracao` na mesma pasta antes de aplicar a primeira. Ele aparece na tela como **Antes de atualizar o banco**. Deploy sem migração nova não gera backup.

Se o backup falhar (pasta sem acesso, disco cheio, banco fora do ar), nenhuma migração é aplicada. O deploy para, e a versão anterior continua no ar. O log do `migrar` diz o motivo.

Para desfazer uma atualização que deu errado, restaure esse arquivo pela tela, voltando também a versão do sistema. Tudo o que foi registrado depois do deploy se perde.

## Pelo terminal da VPS

Descubra o nome do container de backup:

```bash
docker ps --filter "name=backup" --format "{{.Names}}"
```

Fazer um backup:

```bash
docker exec <container-backup> sh /opt/backup/backup.sh manual
```

Listar:

```bash
docker exec <container-backup> sh /opt/backup/restaurar.sh
```

Restaurar (pede para digitar `RESTAURAR`):

```bash
docker exec -it <container-backup> sh /opt/backup/restaurar.sh <arquivo>.dump
```

**Depois de restaurar pelo terminal, faça um novo Deploy no Dokploy**, para atualizar o banco se o backup for de uma versão anterior.

Para restaurar um arquivo trazido de fora, copie-o antes para a pasta de backups da VPS, com `sudo`, e dê permissão de leitura (`chmod 644`).

Na homologação, a restauração pelo terminal é bloqueada, porque não troca os dados pessoais.

## Se algo falhar

Antes de mexer no banco, a restauração confere o arquivo e recusa os vazios, corrompidos ou de outro sistema. Depois, guarda um backup `antes-da-restauracao`, para desfazer, e recria o banco numa única transação: se der erro no meio, nada muda.
