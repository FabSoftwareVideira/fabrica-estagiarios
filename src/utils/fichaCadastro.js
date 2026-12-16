const { cpfValido } = require('./documento');
const { centavos } = require('../public/js/moeda-ficha');
const { digitos, formatarCpf, formatarRg, formatarTelefone, telefoneValido } = require('../public/js/documentos-ficha');
const { dataLocalIso } = require('./datas');
const { calcularPrevisao, validarTurnos, TURNOS, DIAS_FICHA, avisoCargaObrigatoria, normalizarHora, normalizarNome } = require('../public/js/previsao-carga');
const concedentes = require('../models/concedentes');
const { limiteAnosCurso, cursoAnual } = require('../config/cursos');
const { ETAPA } = require('../config/etapasEstagio');

function ler(body) {
    const texto = (valor, max) => typeof valor === 'string' ? valor.trim().slice(0, max) : '';
    const lerTurnos = (prefixo = '') => DIAS_FICHA.flatMap(({ id }) => TURNOS
        .filter(({ chave }) => body['turno_' + prefixo + id + '_' + chave] === 'on')
        .map(({ chave }) => ({ dia: id, turno: chave,
            entrada: normalizarHora(texto(body['entrada_' + prefixo + id + '_' + chave], 6)),
            saida: normalizarHora(texto(body['saida_' + prefixo + id + '_' + chave], 6)) })));
    const usaQuadros = body.quadro_turnos === '1';
    return {
        turnos: usaQuadros ? lerTurnos() : null,
        horarioDiferenciado: usaQuadros && body.horario_diferenciado === 'on' ? {
            inicio: texto(body.horario_alt_inicio, 12),
            fim: texto(body.horario_alt_fim, 12),
            turnos: lerTurnos('alt_'),
        } : null,
        dadosPessoais: body.ficha_dados_pessoais === '1' ? {
            telefone: texto(body.ficha_telefone, 25), rg: texto(body.ficha_rg, 14),
            orgao: texto(body.ficha_orgao, 150), cpf: texto(body.ficha_cpf, 14),
        } : null,
        nome: texto(body.concedente_nome, 200),
        documento: texto(body.concedente_documento, 24),
        referenciaConcedente: /^\d{1,9}$/.test(String(body.concedente_referencia || '')) ? String(body.concedente_referencia) : '',
        semestre: texto(body.semestre_curso, 2),
        inicio: texto(body.previsao_inicio, 12),
        fim: texto(body.previsao_fim, 12),
        bolsa: texto(body.valor_bolsa, 30),
        transporte: texto(body.valor_transporte, 30),
        dispensa: body.dispensa_transporte === 'on',
        motivo: texto(body.motivo_dispensa, 1001),
        pedagogia: {
            etapa: texto(body.pedagogia_etapa, 40),
            tipoEscola: texto(body.pedagogia_tipo, 40),
            nomeEscola: texto(body.pedagogia_escola, 200),
            enderecoEscola: texto(body.pedagogia_endereco, 500),
        },
    };
}

function documentoConcedente(valor) {
    if (!/^[A-Z0-9.\/-]+$/i.test(valor)) return null;
    const limpo = valor.replace(/[.\/-]/g, '').toUpperCase();
    if (/^\d{11}$/.test(limpo)) return cpfValido(limpo) ? limpo : null;
    if (!/^[A-Z0-9]{12}\d{2}$/.test(limpo) || /^(\d)\1{13}$/.test(limpo)) return null;
    const base = Array.from(limpo.slice(0, 12), c => c.charCodeAt(0) - 48);
    const digito = (valores, pesos) => {
        const resto = valores.reduce((soma, numero, i) => soma + numero * pesos[i], 0) % 11;
        return resto < 2 ? 0 : 11 - resto;
    };
    const primeiro = digito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const segundo = digito([...base, primeiro], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return limpo.endsWith(String(primeiro) + segundo) ? limpo : null;
}


function validarDadosPessoais(dadosPessoais, cpfSupervisor, errar) {
    const dados = dadosPessoais || {};
    const telefone = dados.telefone || '';
    const cpf = dados.cpf || '';
    const rg = (dados.rg || '').toUpperCase().replace(/[.\-]/g, '');
    if (!telefoneValido(telefone)) errar(ETAPA.estagiario, 'Informe o telefone/WhatsApp com DDD e 11 dígitos, no formato (49) 9 1234-5678.');
    if (!/^(?:\d{1,11}|\d{1,10}X)$/.test(rg)) errar(ETAPA.estagiario, 'Informe o RG conforme aparece no documento.');
    if (!dados.orgao) errar(ETAPA.estagiario, 'Informe o órgão expedidor do RG.');
    if (!/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(cpf) || !cpfValido(cpf)) {
        errar(ETAPA.estagiario, 'Informe um CPF válido para o estudante.');
    } else if (digitos(cpf) === digitos(cpfSupervisor)) {
        errar(ETAPA.estagiario, 'O CPF do estudante deve ser diferente do CPF do supervisor.');
    }
    return { telefone: formatarTelefone(telefone), rg: formatarRg(rg), orgao: dados.orgao, cpf: formatarCpf(cpf) };
}

async function validar(dados, quadro, errar, { doEstudante, curso, cpfSupervisor }) {
    const ficha = dados.ficha;
    const dadosPessoais = doEstudante || ficha.dadosPessoais ? validarDadosPessoais(ficha.dadosPessoais, cpfSupervisor, errar) : null;
    const cadastro = ficha.referenciaConcedente ? await concedentes.buscar(ficha.referenciaConcedente) : null;
    const vinculo = cadastro && normalizarNome(cadastro.nome) === normalizarNome(ficha.nome) ? cadastro : null;
    const documento = ficha.documento ? documentoConcedente(ficha.documento) : vinculo?.documento;
    const concedente = vinculo && vinculo.documento === documento ? vinculo : documento && await concedentes.buscarPorDocumento(documento);
    const convenio = concedente?.ativo ? concedente.numero_convenio || null : null;
    ficha.convenio = convenio || '';
    if (!ficha.nome) errar(ETAPA.concedente, 'Informe o nome da empresa ou pessoa concedente.');
    if (!documento) errar(ETAPA.concedente, 'Informe um CPF ou CNPJ válido da concedente, com os dígitos verificadores corretos.');
    if (concedente && !concedente.ativo) errar(ETAPA.concedente, 'A concedente está inativa. Consulte o setor de estágios.');

    const integralizado = dados.ano_curso === 'integralizado';
    const ano = Number(dados.ano_curso);
    const semestre = Number(ficha.semestre);
    const maximoAnos = limiteAnosCurso(curso);
    // os cursos técnicos integrados são anuais: só o ano, sem semestre nem fase
    const anual = cursoAnual(curso);
    const anoValido = !integralizado && ano >= 1 && ano <= maximoAnos;
    const fase = anoValido && !anual && [1, 2].includes(semestre) ? (ano - 1) * 2 + semestre : null;
    if (!integralizado && !(anual ? anoValido : fase)) {
        errar(ETAPA.curso, anual ? 'Informe o ano em curso, de 1 a ' + maximoAnos + ', ou selecione curso integralizado.'
            : 'Informe o ano e o semestre em curso. Para este curso, o ano vai de 1 a ' + maximoAnos + ', ou selecione curso integralizado.');
    }

    const naoObrigatorio = dados.tipo_estagio === 'nao_obrigatorio';
    const remunerado = naoObrigatorio || dados.remunerado === 'on';
    const bolsa = remunerado ? centavos(ficha.bolsa) : null;
    if (remunerado && (bolsa === null || (naoObrigatorio && bolsa < 1000))) {
        errar(ETAPA.estagio, naoObrigatorio ? 'Informe uma bolsa mensal de pelo menos R$ 10,00, como na ficha de cadastro.' : 'Informe um valor mensal válido.');
    }
    const dispensa = naoObrigatorio && ficha.dispensa;
    const transporte = naoObrigatorio && !dispensa ? centavos(ficha.transporte) : null;
    if (naoObrigatorio && !dispensa && transporte === null) errar(ETAPA.estagio, 'Informe o auxílio-transporte diário ou justifique a dispensa.');
    if (dispensa && (!ficha.motivo || ficha.motivo.length > 1000)) errar(ETAPA.estagio, 'Informe o motivo da dispensa, com até 1.000 caracteres.');

    const pedagogia = /pedagogia/i.test(String(curso || '')) ? ficha.pedagogia : null;
    if (pedagogia) {
        if (!/^Estágio [1-4]$/.test(pedagogia.etapa)) errar(ETAPA.horarios, 'Selecione a etapa do estágio de Pedagogia.');
        if (!['Escola Municipal', 'Escola Estadual'].includes(pedagogia.tipoEscola)) errar(ETAPA.horarios, 'Selecione o tipo de escola para o estágio de Pedagogia.');
        if (!pedagogia.nomeEscola || !pedagogia.enderecoEscola) errar(ETAPA.horarios, 'Informe o nome e o endereço completo da escola.');
    }

    const horarios = ficha.turnos || Object.entries(quadro || {}).map(([dia, horario]) => ({ dia: Number(dia), entrada: horario.inicio, saida: horario.fim }));
    const escala = ficha.turnos ? validarTurnos(ficha.turnos) : { quadro };
    const previsao = escala.erro ? escala : calcularPrevisao(ficha.inicio, ficha.fim, horarios, ficha.horarioDiferenciado);
    if (doEstudante && ficha.inicio && ficha.inicio < dataLocalIso()) errar(ETAPA.horarios, 'A data de início não pode ser anterior a hoje.');
    else if (previsao.erro || previsao.totalMinutos === 0) errar(ETAPA.horarios, previsao.erro || 'O período informado não tem horas de estágio previstas.');
    else if (naoObrigatorio) dados.carga_horaria = String(Math.ceil(previsao.totalMinutos / 60));
    else {
        const aviso = avisoCargaObrigatoria(previsao.totalMinutos, Number(dados.carga_horaria));
        if (aviso) errar(ETAPA.horarios, aviso);
    }

    return {
        concedente, nome: ficha.nome, remunerado, quadro: escala.quadro,
        registro: {
            documentoConcedente: documento, nomeInformado: ficha.nome, numeroConvenio: convenio,
            ano: dados.ano_curso, semestre: fase ? semestre : null, fase,
            inicio: ficha.inicio, fim: ficha.fim, minutosPrevistos: previsao.totalMinutos ?? null,
            ...(ficha.horarioDiferenciado ? { horarioDiferenciado: ficha.horarioDiferenciado } : {}),
            bolsaMensalCentavos: bolsa, transporteDiarioCentavos: transporte,
            dispensaTransporte: dispensa, motivoDispensa: dispensa ? ficha.motivo : null,
            ...(pedagogia ? { pedagogia } : {}),
            ...(dadosPessoais ? { dadosPessoais } : {}),
        },
    };
}

module.exports = { ler, validar, documentoConcedente };
