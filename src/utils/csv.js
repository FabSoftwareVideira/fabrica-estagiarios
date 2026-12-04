// Leitura de CSV sem dependências. Aceita o que as planilhas costumam gerar:
// separador ";" (Excel em português), "," ou tabulação; campos entre aspas, com
// aspas duplicadas ("") dentro; quebras de linha \n ou \r\n; e a marca BOM que
// o Excel põe no começo do arquivo em UTF-8.

// Escolhe o separador pela primeira linha: o que mais aparece fora de aspas.
function detectarSeparador(texto) {
    const primeira = texto.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
    const contagem = [';', ',', '\t'].map((s) => [s, primeira.split(s).length - 1]);
    contagem.sort((a, b) => b[1] - a[1]);
    return contagem[0][1] > 0 ? contagem[0][0] : ';';
}

// Devolve as linhas como listas de campos (já sem espaços nas pontas),
// ignorando linhas totalmente vazias.
function lerCsv(conteudo) {
    const texto = String(conteudo || '').replace(/^﻿/, '');
    const separador = detectarSeparador(texto);
    const linhas = [];
    let linha = [];
    let campo = '';
    let entreAspas = false;
    for (let i = 0; i < texto.length; i += 1) {
        const c = texto[i];
        if (entreAspas) {
            if (c === '"' && texto[i + 1] === '"') { campo += '"'; i += 1; }
            else if (c === '"') entreAspas = false;
            else campo += c;
        } else if (c === '"') {
            entreAspas = true;
        } else if (c === separador) {
            linha.push(campo); campo = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && texto[i + 1] === '\n') i += 1;
            linha.push(campo); campo = '';
            linhas.push(linha); linha = [];
        } else {
            campo += c;
        }
    }
    if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas
        .map((l) => l.map((v) => v.trim()))
        .filter((l) => l.some((v) => v !== ''));
}

// Campo pronto para escrever num CSV separado por ";".
function celula(valor) {
    const texto = String(valor ?? '');
    return /[";\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

module.exports = { lerCsv, detectarSeparador, celula };
