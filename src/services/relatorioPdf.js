// PDF do relatório descritivo escrito no sistema (modelo do Curso Técnico em
// Informática). Não reproduz as caixas do modelo: mantém o cabeçalho com o
// brasão da República e o título, e organiza as mesmas seções em texto corrido.
const fs = require('fs/promises');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { SECOES_EMPRESA, SECOES_FINAIS } = require('../config/relatorio');
const { formatarDataBr } = require('../utils/datas');

const BRASAO = path.join(__dirname, '..', '..', 'docs', 'brasao-republica.jpg');
const A4 = [595.28, 841.89];
const MARGEM = 56;
const LARGURA = A4[0] - 2 * MARGEM;
const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.35, 0.35, 0.35);
const LINHA = rgb(0.75, 0.75, 0.75);

// As fontes padrão do PDF só têm o alfabeto latino (WinAnsi).
function limpar(texto) {
    return String(texto ?? '')
        .replace(/ /g, ' ')
        .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[•●]/g, '-')
        .replace(/\t/g, '    ')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '')
        .replace(/[^\x0a\x0d\x20-ÿ]/g, '');
}

function quebrar(texto, fonte, tamanho, largura) {
    const linhas = [];
    limpar(texto).split(/\r?\n/).forEach((paragrafo) => {
        const palavras = paragrafo.split(/\s+/).filter(Boolean);
        if (!palavras.length) { linhas.push(''); return; }
        let linha = '';
        for (let palavra of palavras) {
            const teste = linha ? `${linha} ${palavra}` : palavra;
            if (fonte.widthOfTextAtSize(teste, tamanho) <= largura) { linha = teste; continue; }
            if (linha) linhas.push(linha);
            // palavra maior que a linha (um link, por exemplo): corta
            while (fonte.widthOfTextAtSize(palavra, tamanho) > largura) {
                let corte = palavra.length;
                while (corte > 1 && fonte.widthOfTextAtSize(palavra.slice(0, corte), tamanho) > largura) corte -= 1;
                linhas.push(palavra.slice(0, corte));
                palavra = palavra.slice(corte);
            }
            linha = palavra;
        }
        if (linha) linhas.push(linha);
    });
    return linhas;
}

// horas: carga horária validada (soma dos registros validados, que pode passar do mínimo)
async function gerarRelatorioPdf({ aluno, dados, periodo, horas }) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(`Relatório descritivo de estágio - ${limpar(aluno.nome)}`);
    const normal = await pdf.embedFont(StandardFonts.Helvetica);
    const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
    const brasao = await pdf.embedJpg(await fs.readFile(BRASAO));

    let pagina;
    let y;
    const novaPagina = () => {
        pagina = pdf.addPage(A4);
        y = A4[1] - MARGEM;
    };
    const garantir = (altura) => { if (y - altura < MARGEM + 20) novaPagina(); };

    const escrever = (conteudo, { fonte = normal, tamanho = 11, entrelinha = 1.45, recuo = 0, centralizar = false, cor = PRETO } = {}) => {
        quebrar(conteudo, fonte, tamanho, LARGURA - recuo).forEach((linha) => {
            garantir(tamanho * entrelinha);
            const x = centralizar ? (A4[0] - fonte.widthOfTextAtSize(linha, tamanho)) / 2 : MARGEM + recuo;
            pagina.drawText(linha, { x, y: y - tamanho, size: tamanho, font: fonte, color: cor });
            y -= tamanho * entrelinha;
        });
    };
    const espaco = (n) => { y -= n; };
    const secao = (titulo) => {
        garantir(40);
        espaco(10);
        escrever(titulo, { fonte: negrito, tamanho: 12 });
        pagina.drawLine({ start: { x: MARGEM, y: y + 4 }, end: { x: A4[0] - MARGEM, y: y + 4 }, thickness: 0.6, color: LINHA });
        espaco(6);
    };
    const subtitulo = (titulo) => { garantir(34); espaco(4); escrever(titulo, { fonte: negrito, tamanho: 11 }); };
    const campo = (rotulo, valor) => {
        const larguraRotulo = negrito.widthOfTextAtSize(`${rotulo} `, 11);
        const linhas = quebrar(valor || '-', normal, 11, LARGURA - larguraRotulo);
        garantir(16);
        pagina.drawText(limpar(rotulo), { x: MARGEM, y: y - 11, size: 11, font: negrito });
        linhas.forEach((linha, i) => {
            if (i > 0) garantir(16);
            pagina.drawText(linha, { x: MARGEM + larguraRotulo, y: y - 11, size: 11, font: normal });
            y -= 16;
        });
    };

    // ── cabeçalho: brasão, instituição e título ─────────────────────────────
    novaPagina();
    const tamanhoBrasao = 52;
    pagina.drawImage(brasao, { x: (A4[0] - tamanhoBrasao) / 2, y: y - tamanhoBrasao, width: tamanhoBrasao, height: tamanhoBrasao * (brasao.height / brasao.width) });
    y -= tamanhoBrasao + 8;
    ['Ministério da Educação', 'Secretaria de Educação Profissional e Tecnológica', 'Instituto Federal Catarinense', 'Campus Videira']
        .forEach((linha) => escrever(linha, { tamanho: 10, entrelinha: 1.3, centralizar: true }));
    espaco(16);
    escrever('RELATÓRIO DESCRITIVO DE ESTÁGIO', { fonte: negrito, tamanho: 14, centralizar: true });
    escrever(aluno.curso || 'Curso Técnico em Informática Integrado ao Ensino Médio', { fonte: negrito, tamanho: 11, centralizar: true });
    espaco(6);

    // ── 1 e 2: dados preenchidos pelo sistema ───────────────────────────────
    secao('1. DADOS DE IDENTIFICAÇÃO');
    campo('Estagiário(a):', aluno.nome);
    campo('Orientador(a):', aluno.orientador_nome);
    campo('Supervisor(a):', aluno.supervisor_nome);

    secao('2. DADOS SOBRE O ESTÁGIO');
    campo('Empresa/Instituição:', aluno.empresa);
    campo('Área/Setor:', dados.area);
    campo('Período de realização:', periodo);
    campo('Carga horária:', horas ? `${String(Math.round(horas * 100) / 100).replace('.', ',')}h` : '');

    // ── 3. apresentação da empresa ──────────────────────────────────────────
    secao('3. APRESENTAÇÃO DA EMPRESA');
    SECOES_EMPRESA.forEach(([chave, titulo]) => {
        subtitulo(titulo);
        escrever(dados.empresa?.[chave] || '-', { recuo: 12 });
    });

    // ── 4. atividades ───────────────────────────────────────────────────────
    secao('4. RELATÓRIO DESCRITIVO DAS ATIVIDADES');
    (dados.atividades || []).forEach((a, i) => {
        const n = String(i + 1).padStart(2, '0');
        // o cabeçalho da atividade (nome, setor, período, horas e objetivo) fica junto
        garantir(110);
        subtitulo(`4.${i + 1} Atividade ${n} - ${a.nome}`);
        campo('Setor:', a.setor);
        campo('Período:', a.inicio && a.fim ? `${formatarDataBr(a.inicio)} a ${formatarDataBr(a.fim)}` : '');
        campo('Total de horas:', a.horas ? `${String(a.horas).replace('.', ',')}h` : '');
        campo('Objetivo:', a.objetivo);
        garantir(30);
        escrever('Descrição da atividade realizada e resultados:', { fonte: negrito, tamanho: 11 });
        escrever(a.descricao || '-', { recuo: 12 });
        espaco(4);
    });

    // ── 5. considerações finais ─────────────────────────────────────────────
    secao('5. CONSIDERAÇÕES FINAIS');
    SECOES_FINAIS.forEach(([chave, titulo]) => {
        subtitulo(titulo);
        escrever(dados.finais?.[chave] || '-', { recuo: 12 });
    });

    // rodapé com o nome e a numeração das páginas
    const paginas = pdf.getPages();
    paginas.forEach((p, i) => {
        const rodape = limpar(`${aluno.nome} · Relatório descritivo de estágio · Página ${i + 1} de ${paginas.length}`);
        p.drawText(rodape, { x: (A4[0] - normal.widthOfTextAtSize(rodape, 8)) / 2, y: 28, size: 8, font: normal, color: CINZA });
    });
    return pdf.save();
}

// Bytes do PDF do relatório atual do estudante: o arquivo enviado ou, no
// relatório escrito no sistema, o PDF gerado na hora. null se não houver.
async function pdfDoRelatorio(aluno, relatorio) {
    if (!relatorio) return null;
    if (relatorio.formato === 'pdf') {
        const { buscarArquivo } = require('../models/relatorios');
        const arquivo = await buscarArquivo(aluno.usuario_id, aluno.versao_estagio);
        return arquivo ? Buffer.from(arquivo.arquivo) : null;
    }
    const { listarPorAluno } = require('../models/atividades');
    const { registrosValidados } = require('./relatorioSugestoes');
    const { formatarDataBr } = require('../utils/datas');
    const registros = registrosValidados(await listarPorAluno(aluno.usuario_id));
    const periodo = registros.length ? `${formatarDataBr(registros[0].data)} a ${formatarDataBr(registros[registros.length - 1].data)}` : '';
    const horas = registros.reduce((soma, r) => soma + r.horas, 0);
    return Buffer.from(await gerarRelatorioPdf({ aluno, dados: relatorio.dados || {}, periodo, horas }));
}

module.exports = { gerarRelatorioPdf, pdfDoRelatorio };
