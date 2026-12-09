// Descobre o dia citado em uma fala ("ontem", "na sexta", "dia 3 de novembro"). São
// regras fixas, sem IA: o modelo errava contas com datas.
const { dataLocalIso } = require('./datas');

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const UNIDADES = ['', 'um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze',
    'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove', 'vinte', ...ateNove('vinte'), 'trinta', 'trinta e um'];
function ateNove(dezena) {
    return ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'].map((n) => `${dezena} e ${n}`);
}
const POR_EXTENSO = new Map([...UNIDADES.map((nome, n) => [nome, n]).slice(1), ['primeiro', 1], ['catorze', 14]]);

const simplificar = (texto) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const alternativas = (lista) => [...lista].sort((a, b) => b.length - a.length).join('|');

const RELATIVO = /\b(anteontem|ontem|hoje)\b/g;
const DA_SEMANA = new RegExp(`\\b(${SEMANA.join('|')})\\b([- ]feira\\b)?(?:,? (?:d?a )?(semana passada|passada|passado)\\b)?( *[a-z]+)?`, 'g');
const DO_MES = new RegExp(`\\bdia (\\d{1,2}|${alternativas(POR_EXTENSO.keys())})\\b(?:[º°])?(?: (?:de|do) (${MESES.join('|')})\\b|/(\\d{1,2})\\b)?`, 'g');
// "segunda" também é ordinal ("a segunda máquina"): sem "feira", só vale antes destas palavras ou de um verbo ("fiz", "instalei")
const ORDINAIS = new Set(['segunda', 'quarta', 'quinta', 'sexta']);
const SEGUE_DIA = /^(|de|da|das|do|a|as|ao|e|eu|no|na|nos|nas|em|entre|fiz|fui|fizemos|\w+ei|\w+i|\w+mos)$/;

// { citou, data }: data fica vazia quando o dia foi citado mas não deu para ter certeza
// (mais de um dia, domingo, data futura). Sempre a ocorrência mais recente, até hoje.
function diaFalado(fala, hoje = dataLocalIso()) {
    const texto = simplificar(fala);
    const [ano, mes, dia] = hoje.split('-').map(Number);
    const diasAtras = (n) => dataLocalIso(new Date(ano, mes - 1, dia - n));
    const hojeNaSemana = new Date(ano, mes - 1, dia).getDay();
    const achados = new Set();

    for (const [, palavra] of texto.matchAll(RELATIVO)) achados.add(diasAtras(['hoje', 'ontem', 'anteontem'].indexOf(palavra)));

    for (const [, nome, feira, passada, seguinte = ''] of texto.matchAll(DA_SEMANA)) {
        if (ORDINAIS.has(nome) && !feira && !passada && !SEGUE_DIA.test(seguinte.trim())) {
            achados.add('');
            continue;
        }
        const numero = SEMANA.indexOf(nome);
        let atras = (hojeNaSemana - numero + 7) % 7;
        if (passada === 'semana passada') atras = ((hojeNaSemana + 6) % 7) + 7 - ((numero + 6) % 7);
        else if (passada && atras === 0) atras = 7;
        achados.add(diasAtras(atras));
    }

    for (const [, numero, nomeMes, numeroMes] of texto.matchAll(DO_MES)) {
        const d = Number(numero) || POR_EXTENSO.get(numero) || 0;
        const m = nomeMes ? MESES.indexOf(nomeMes) + 1 : Number(numeroMes) || null;
        // sem o mês, este ou o anterior; com o mês, este ano ou o anterior
        const opcoes = m ? [[ano, m], [ano - 1, m]] : [[ano, mes], mes === 1 ? [ano - 1, 12] : [ano, mes - 1]];
        achados.add(opcoes.map(([a, mm]) => `${a}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
            .find((iso) => iso <= hoje && dataLocalIso(new Date(`${iso}T12:00:00`)) === iso) || '');
    }

    const [unico = ''] = achados;
    const certo = achados.size === 1 && unico && new Date(`${unico}T12:00:00`).getDay() !== 0;
    return { citou: achados.size > 0, data: certo ? unico : '' };
}

module.exports = { diaFalado };
