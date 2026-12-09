# Falar a atividade (voz com IA)

Na tela **Registrar atividade**, o estudante fala o que fez e o sistema preenche o formulário. Ele confere e salva: nada é gravado sozinho.

1. O navegador grava até 1 minuto e envia o áudio ao sistema.
2. O **Whisper** transforma a fala em texto.
3. O **Ollama** separa o horário e a descrição. O dia sai de regras fixas (`src/utils/diaFalado.js`), porque a IA errava datas.

Tudo roda no servidor do campus. O sistema não guarda o áudio nem a transcrição.

Sem `WHISPER_URL` e `OLLAMA_URL`, o botão não aparece e o formulário funciona como sempre.

## Testar em desenvolvimento

Precisa de uma GPU NVIDIA para o Ollama. O Whisper usa o mesmo modelo da VPS, mas na CPU, por isso é mais lento. Na primeira vez, baixa cerca de 4 GB (uns 8 GB em disco). Para ir mais rápido, com menos precisão, defina `DEV_WHISPER_MODELO=small`.

```bash
docker compose -f docker-compose.dev.yml -f docker-compose.dev.voz.yml up -d
```

Se o `qwen2.5:7b` ainda não estiver no computador:

```bash
docker compose -f docker-compose.dev.yml -f docker-compose.dev.voz.yml exec ollama ollama pull qwen2.5:7b
```

Abra `http://localhost:3000` no próprio computador: pelo endereço de rede, sem HTTPS, o navegador bloqueia o microfone.

Para desligar a IA:

```bash
docker compose -f docker-compose.dev.yml up -d --remove-orphans
```

## Ativar no Dokploy

Comece pela homologação.

1. Na VPS, confira se a rede do Ollama existe. **O deploy do sistema falha sem ela.**

   ```bash
   docker network inspect ollama-shared --format '{{.Name}}'
   ```

2. Crie um serviço **Compose** para o Whisper, apontando para este repositório, com o arquivo `./ia/docker-compose.yml`, e faça o deploy. Na primeira vez, ele baixa a imagem (11 GB, e mais que isso depois de aberta) e o modelo. Confira o espaço com `df -h` e reserve uns 30 GB.
3. No **Environment** do sistema, acrescente as variáveis e faça um novo deploy:

   ```
   WHISPER_URL=http://whisper:9000
   OLLAMA_URL=http://ollama:11434
   OLLAMA_MODEL=qwen2.5:7b
   OLLAMA_NUM_CTX=8192
   ```

   Use em `OLLAMA_MODEL` e `OLLAMA_NUM_CTX` os mesmos valores do fabrica-planos. Com valores diferentes, o Ollama recarrega o modelo a cada troca e os dois sistemas ficam lentos.

Para desativar, apague `WHISPER_URL` e faça um novo deploy.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| O botão não aparece | Conferir as variáveis e fazer um novo deploy. O microfone também exige HTTPS. |
| "Não foi possível entender a gravação agora" | Ver o log do Whisper e do sistema (linhas com `[voz]`). |
| Só a descrição é preenchida, com a fala inteira | O Ollama está ocupado com o fabrica-planos, parado ou sem o modelo. |
| Erro logo depois de ligar o Whisper | Ele ainda está baixando ou carregando o modelo. Esperar a linha `Uvicorn running` no log dele. |
| Falta memória na GPU | Definir `WHISPER_MODELO=small` no serviço do Whisper. |
