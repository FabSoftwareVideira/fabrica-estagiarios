#!/usr/bin/env bash
# Espera a versão nova entrar no ar depois do pedido de deploy ao Dokploy.
#
#   conferir-deploy.sh <endereço público> <commit esperado> [minutos]
#
# Lê o commit no rodapé da página pública /privacidade (o mesmo que a tela mostra)
# e confere o /health. Aceita o commit esperado ou um mais novo da mesma branch:
# o Dokploy publica a ponta da branch, que pode já ter avançado.
# Precisa do histórico do git (checkout com fetch-depth: 0).
set -uo pipefail

url="${1%/}"
esperado="$2"
limite_min="${3:-15}"
intervalo=20
fim=$(( $(date +%s) + limite_min * 60 ))
ultimo=""

commit_no_ar() {
    curl -fsS --max-time 15 "${url}/privacidade" 2>/dev/null \
        | grep -oE 'title="commit [0-9a-f]{40}' | head -n1 | grep -oE '[0-9a-f]{40}'
}

echo "⏳ Esperando ${esperado:0:7} em ${url} (até ${limite_min} min)..."
while (( $(date +%s) < fim )); do
    no_ar="$(commit_no_ar || true)"
    if [[ -n "${no_ar}" && "${no_ar}" != "${ultimo}" ]]; then
        echo "   no ar agora: ${no_ar:0:7}"
        ultimo="${no_ar}"
    fi
    if [[ -n "${no_ar}" ]] && { [[ "${no_ar}" == "${esperado}" ]] || git merge-base --is-ancestor "${esperado}" "${no_ar}" 2>/dev/null; }; then
        saude="$(curl -fsS --max-time 15 "${url}/health" 2>/dev/null || true)"
        if [[ "${saude}" == *'"status":"ok"'* ]]; then
            [[ "${no_ar}" == "${esperado}" ]] || echo "ℹ️ Está no ar ${no_ar:0:7}, mais novo que ${esperado:0:7} e com ele incluído."
            echo "✅ Versão no ar e saudável: ${no_ar:0:7}"
            exit 0
        fi
        echo "   versão nova no ar, mas o /health ainda não respondeu ok: ${saude:-sem resposta}"
    fi
    sleep "${intervalo}"
done

echo "::error::A versão ${esperado:0:7} não entrou no ar em ${limite_min} min (no ar: ${ultimo:0:7}). Veja o log do deploy no Dokploy; se o serviço migrar falhou, ele lista as variáveis de ambiente a corrigir. A versão anterior continua no ar."
exit 1
