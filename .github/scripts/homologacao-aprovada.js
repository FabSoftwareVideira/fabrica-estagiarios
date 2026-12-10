#!/usr/bin/env node
// Diz se um commit já passou pelo workflow de homologação (testes + deploy) com sucesso.
// Usado pelo deploy de produção para não rodar os mesmos testes de novo.
//
//   node .github/scripts/homologacao-aprovada.js <sha>
//
// Variáveis: GITHUB_REPOSITORY (dono/repo), GITHUB_TOKEN (opcional em repositório
// público), GITHUB_OUTPUT e GITHUB_STEP_SUMMARY (preenchidas pelo Actions).
// Escreve "aprovado=true|false" e "execucao=<url>" no GITHUB_OUTPUT.
// Qualquer falha na consulta conta como "não aprovado": na dúvida, os testes rodam.
const fs = require('node:fs');

const WORKFLOW = 'deploy-homologacao.yml';

async function consultar(repositorio, sha, token) {
    const url = `https://api.github.com/repos/${repositorio}/actions/workflows/${WORKFLOW}/runs?head_sha=${sha}&status=success&per_page=1`;
    const cabecalhos = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) cabecalhos.Authorization = `Bearer ${token}`;
    const resposta = await fetch(url, { headers: cabecalhos });
    if (!resposta.ok) throw new Error(`GitHub respondeu HTTP ${resposta.status}`);
    const dados = await resposta.json();
    const execucao = (dados.workflow_runs || []).find((r) => r.head_sha === sha && r.conclusion === 'success');
    return execucao ? execucao.html_url : null;
}

function anotar(arquivo, texto) {
    if (arquivo) fs.appendFileSync(arquivo, `${texto}\n`);
}

async function main() {
    const sha = process.argv[2];
    const repositorio = process.env.GITHUB_REPOSITORY;
    if (!sha || !repositorio) {
        console.error('uso: GITHUB_REPOSITORY=dono/repo node homologacao-aprovada.js <sha>');
        process.exit(2);
    }
    let execucao = null;
    try {
        execucao = await consultar(repositorio, sha, process.env.GITHUB_TOKEN);
    } catch (erro) {
        console.log(`::warning::Não deu para consultar a homologação (${erro.message}); os testes vão rodar.`);
    }
    const curto = sha.slice(0, 7);
    if (execucao) {
        console.log(`✅ O commit ${curto} já passou na homologação: ${execucao}`);
        anotar(process.env.GITHUB_STEP_SUMMARY, `✅ Commit \`${curto}\` já aprovado na homologação ([execução](${execucao})): testes não repetidos.`);
    } else {
        console.log(`ℹ️ O commit ${curto} não tem deploy de homologação aprovado; os testes vão rodar.`);
        anotar(process.env.GITHUB_STEP_SUMMARY, `ℹ️ Commit \`${curto}\` sem homologação aprovada: testes completos antes do deploy.`);
    }
    anotar(process.env.GITHUB_OUTPUT, `aprovado=${execucao ? 'true' : 'false'}`);
    anotar(process.env.GITHUB_OUTPUT, `execucao=${execucao || ''}`);
}

main();
