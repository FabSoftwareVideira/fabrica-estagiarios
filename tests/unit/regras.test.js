// Testes unitários das regras puras: datas, horário de trabalho, cálculo da
// ata, papéis, situação do estágio, FAC e configuração de e-mail.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const datas = require('../../src/utils/datas');
const { validarHorarioTrabalho, DIAS_TRABALHO } = require('../../src/utils/horarioTrabalho');
const ata = require('../../src/utils/ata');
const papeis = require('../../src/config/papeis');
const { estagioStatus, etapaAtual, ETAPAS } = require('../../src/config/status');
const { lerFac, mediaFac, CRITERIOS_FAC } = require('../../src/utils/fac');
const { obterConfiguracaoEmail, escaparHtml } = require('../../src/services/email');
const { dadosParaPdf } = require('../../src/services/ataDados');

describe('datas', () => {
    test('dataLocalIso usa o calendário local', () => {
        assert.equal(datas.dataLocalIso(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
    });

    test('dataIsoValida recusa formatos e dias inexistentes', () => {
        assert.equal(datas.dataIsoValida('2024-02-29'), true);
        for (const valor of ['2026-02-29', '2026-13-01', '2026-1-01', '01/02/2026', '', null, 20260101]) {
            assert.equal(datas.dataIsoValida(valor), false, String(valor));
        }
    });

    test('dataParaInput aceita texto, Date e timestamp', () => {
        assert.equal(datas.dataParaInput('2026-03-04T10:00:00Z'), '2026-03-04');
        assert.equal(datas.dataParaInput(new Date(2026, 2, 4)), '2026-03-04');
        assert.equal(datas.dataParaInput(new Date(2026, 2, 4).getTime()), '2026-03-04');
        assert.equal(datas.dataParaInput(new Date('inválida')), '');
        assert.equal(datas.dataParaInput(null), '');
    });

    test('formatarDataBr e formatarHora', () => {
        assert.equal(datas.formatarDataBr('2026-03-04'), '04/03/2026');
        assert.equal(datas.formatarDataBr(''), '');
        assert.equal(datas.formatarHora('08:30:00'), '08:30');
        assert.equal(datas.formatarHora(null), '');
    });

    test('nomeParaArquivo tira acentos e símbolos', () => {
        assert.equal(datas.nomeParaArquivo('  João da Conceição / 2º ano '), 'Joao-da-Conceicao-2-ano');
        assert.equal(datas.nomeParaArquivo('***'), 'aluno');
        assert.equal(datas.nomeParaArquivo(null, 'ficha'), 'ficha');
    });

    test('periodoDasAtividades considera só as validadas', () => {
        const lista = [
            { data: '2026-05-10', status_validacao: 'validada' },
            { data: '2026-03-01', status_validacao: 'pendente' },
            { data: new Date(2026, 3, 2), status_validacao: 'validada' },
            { data: null, status_validacao: 'validada' },
        ];
        assert.equal(datas.periodoDasAtividades(lista), '02/04/2026 a 10/05/2026');
        assert.equal(datas.periodoDasAtividades([]), '');
        assert.equal(datas.periodoDasAtividades(undefined), '');
    });
});

describe('horário de trabalho', () => {
    const corpo = { horario_inicio_1: '08:00', horario_fim_1: '12:00', horario_inicio_3: '13:00', horario_fim_3: '17:30' };

    test('aceita um dia ou vários, sem repetir', () => {
        assert.deepEqual(validarHorarioTrabalho('1', corpo), { horarioTrabalho: { 1: { inicio: '08:00', fim: '12:00' } } });
        assert.deepEqual(Object.keys(validarHorarioTrabalho(['1', '3', '1'], corpo).horarioTrabalho), ['1', '3']);
        assert.equal(DIAS_TRABALHO.length, 6);
    });

    test('recusa dia inválido, horário ausente, invertido ou acima de 6 horas', () => {
        assert.match(validarHorarioTrabalho([], corpo).erro, /ao menos um dia/);
        assert.match(validarHorarioTrabalho(['7'], corpo).erro, /ao menos um dia/);
        assert.match(validarHorarioTrabalho(['2'], corpo).erro, /entrada e saída/);
        assert.match(validarHorarioTrabalho(['1'], { horario_inicio_1: '8:00', horario_fim_1: '12:00' }).erro, /entrada e saída/);
        assert.match(validarHorarioTrabalho(['1'], { horario_inicio_1: '12:00', horario_fim_1: '12:00' }).erro, /posterior/);
        assert.match(validarHorarioTrabalho(['1'], { horario_inicio_1: '07:00', horario_fim_1: '13:01' }).erro, /6 horas/);
    });
});

describe('cálculo da ata (FARE)', () => {
    test('nota final é a soma ponderada dividida por 10', () => {
        const r = ata.calcularAta({ fac: 8, fapo: 9, faa: 10, banca: [[7, 8, 9], [10, 10, 10], [6, 6, 6]] });
        // 8*2 + 9*2 + 10*1 + 8*2 + 10*2 + 6*1 = 86 → 8,6
        assert.equal(r.final, 8.6);
        assert.deepEqual(r.mediasBanca, [8, 10, 6]);
        assert.equal(r.linhas.apresentacao.pontos, 1.6);
    });

    test('notas ausentes não contam, e média ignora campos vazios', () => {
        const r = ata.calcularAta({ fac: '', fapo: null, faa: undefined, banca: [[10, '', null], [], undefined] });
        assert.equal(r.final, 2);
        assert.equal(r.linhas.fac.nota, null);
        assert.equal(r.linhas.pratica.nota, null);
        assert.equal(ata.calcularAta({}).final, 0);
    });

    test('auxiliares de nota', () => {
        assert.equal(ata.media(['', 'x', 4, '6']), 5);
        assert.equal(ata.media([]), null);
        assert.equal(ata.notaDaFaa({ notas: [10, 8] }), 9);
        assert.equal(ata.notaDaFaa({ notas: [] }), null);
        assert.equal(ata.notaDaFaa(null), null);
        assert.equal(ata.formatarNotaBr(8.25, 2), '8,25');
        assert.equal(ata.formatarNotaBr(''), '');
        assert.equal(ata.arredondar(1.005), 1.01);
        assert.equal(ata.ehNumero('0'), true);
        assert.equal(ata.ehNumero(Infinity), false);
    });

    test('dados do PDF da ata: FAC atual enquanto o estágio não foi encerrado', () => {
        const aluno = { nome: 'Ana', empresa: 'Agro', horas_realizadas: '120.50', encerrado_em: null, orientador_nome: 'Olga' };
        const fare = { periodo: '', nota_fac: 5, nota_faa_manual: 7, banca: [[8, 8, 8], [8, 8, 8], [8, 8, 8]], resultado: 'aprovado' };
        const atividades = [{ data: '2026-05-10', status_validacao: 'validada' }];

        const d = dadosParaPdf({ aluno, fare, atividades, fac: { nota: 9 }, faa: null, fapo: { nota: 8 } });
        assert.equal(d.fac, 9);
        assert.equal(d.faa, 7);
        assert.equal(d.fapo, 8);
        assert.equal(d.horas, 120.5);
        assert.equal(d.periodo, '10/05/2026 a 10/05/2026');
        assert.equal(d.orientadorNome, 'Olga');

        const encerrado = dadosParaPdf({ aluno: { ...aluno, encerrado_em: new Date(), empresa: null }, fare, atividades, fac: { nota: 9 },
            faa: { notas: [10, 6] }, fapo: null, orientadorNome: 'Outro' });
        assert.equal(encerrado.fac, 5);
        assert.equal(encerrado.faa, 8);
        assert.equal(encerrado.fapo, null);
        assert.equal(encerrado.empresa, '');
        assert.equal(encerrado.orientadorNome, 'Outro');
    });
});

describe('papéis', () => {
    test('papeisDoPerfil: conta interna acumula papéis; supervisor externo é restrito', () => {
        assert.deepEqual(papeis.papeisDoPerfil({ cargo: 'admin', papel_servidor: true, papel_orientador: false, papel_supervisor: true }),
            { admin: true, servidor: true, orientador: false, supervisor: true, externo: false });
        assert.deepEqual(papeis.papeisDoPerfil({ cargo: 'supervisor', papel_servidor: true }),
            { admin: false, servidor: false, orientador: false, supervisor: true, externo: true });
        // colunas ausentes (antes da migração) mantêm orientador e supervisor ligados
        assert.deepEqual(papeis.papeisDoPerfil({ cargo: 'comum' }),
            { admin: false, servidor: false, orientador: true, supervisor: true, externo: false });
        assert.equal(papeis.papeisDoPerfil(null).admin, false);
        assert.deepEqual(papeis.CHAVES_PAPEIS, ['admin', 'servidor', 'orientador', 'supervisor']);
    });

    test('quem vê todos os estágios e quem tem estagiários próprios', () => {
        const so = (p, cargo = 'comum') => ({ cargo, papeis: { admin: false, servidor: false, orientador: false, supervisor: false, ...p } });
        assert.equal(papeis.veTodosOsEstagios(so({}, 'admin')), true);
        assert.equal(papeis.veTodosOsEstagios(so({ servidor: true })), true);
        assert.equal(papeis.veTodosOsEstagios(so({ orientador: true })), false);
        assert.equal(papeis.veTodosOsEstagios(null), false);
        assert.equal(papeis.temAlunosProprios(so({ supervisor: true })), true);
        assert.equal(papeis.temAlunosProprios(so({}, 'supervisor')), true);
        assert.equal(papeis.temAlunosProprios(so({ servidor: true })), false);
        assert.equal(papeis.temAlunosProprios({ cargo: 'comum' }), false);
    });

    test('tela inicial por papel', () => {
        const so = (p, cargo = 'comum') => ({ cargo, papeis: { ...p } });
        assert.equal(papeis.telaInicial(null), '/professor/dashboard');
        assert.equal(papeis.telaInicial(so({}, 'supervisor')), '/professor/dashboard');
        assert.equal(papeis.telaInicial(so({ servidor: true, orientador: true })), '/professor/acompanhamento');
        assert.equal(papeis.telaInicial(so({ orientador: true }, 'admin')), '/professor/dashboard');
        assert.equal(papeis.telaInicial(so({}, 'admin')), '/professor/administracao');
        assert.equal(papeis.telaInicial(so({})), '/professor/dashboard');
    });
});

describe('situação do estágio', () => {
    test('rótulo e etapa para cada situação', () => {
        const casos = [
            [null, 'indefinido', 0],
            [{ status: 'lista_espera' }, 'lista_espera', 0],
            [{ status: 'em_andamento' }, 'em_andamento', 1],
            [{ status: 'concluido', encerrado_em: null }, 'aguardando_banca', 2],
            [{ status: 'concluido', encerrado_em: new Date() }, 'encerrado', 3],
            [{ status: 'lista_espera', arquivado: true }, 'arquivado', 0],
        ];
        for (const [aluno, chave, etapa] of casos) {
            assert.equal(estagioStatus(aluno).chave, chave);
            assert.equal(etapaAtual(aluno), etapa, chave);
        }
        assert.equal(ETAPAS.length, 4);
    });
});

describe('FAC', () => {
    const CURSO = 'Curso Técnico em Informática Integrado ao Ensino Médio';
    const corpo = (extra = {}) => ({ empresa: 'Agro', periodo: '01/03 a 01/06', atividades: 'Pomar', comentarios: '',
        local_assinatura: 'Videira', data_assinatura: '2026-11-12',
        ...Object.fromEntries(CRITERIOS_FAC.map((_, i) => [`nota_${i}`, '8,25'])), ...extra });

    test('lê as notas com vírgula e calcula a média', () => {
        const { valores, erros } = lerFac(corpo(), CURSO);
        assert.deepEqual(erros, []);
        assert.equal(valores.notas[0], 8.25);
        // a média trabalha em décimos: cada nota é arredondada antes da soma
        assert.equal(mediaFac(valores.notas), 8.3);
        assert.equal(mediaFac([7, 8, 9, 10, 6, 7, 8, 9, 10, 6]), 8);
    });

    test('aponta curso ausente, campos longos e notas inválidas', () => {
        const { erros } = lerFac(corpo({ empresa: 'x'.repeat(61), nota_0: '10.5', nota_1: '7.333', nota_2: '', comentarios: 'y'.repeat(301) }), '');
        assert.equal(erros.length, 6);
        assert.match(erros[0], /informar o curso/);
        assert.ok(erros.some((e) => /Empresa: preencha com até 60/.test(e)));
        assert.ok(erros.some((e) => /Comentários: use até 300/.test(e)));
    });

    test('local e data da assinatura não vêm do formulário: Videira e a data de hoje', () => {
        const { valores, erros } = lerFac(corpo({ local_assinatura: 'Outra cidade', data_assinatura: '2020-01-01' }), CURSO);
        assert.deepEqual(erros, []);
        assert.equal(valores.local_assinatura, 'Videira');
        assert.equal(valores.data_assinatura, require('../../src/utils/datas').dataLocalIso());
    });
});

describe('matrícula', () => {
    const { lerMatricula } = require('../../src/utils/matricula');

    test('obrigatória: vazia não é válida', () => {
        assert.deepEqual(lerMatricula(''), { valida: false, valor: null });
        assert.deepEqual(lerMatricula('   '), { valida: false, valor: null });
        assert.deepEqual(lerMatricula(undefined), { valida: false, valor: null });
    });

    test('só números, ignorando espaços', () => {
        assert.deepEqual(lerMatricula('2025008076'), { valida: true, valor: '2025008076' });
        assert.deepEqual(lerMatricula(' 2025 008 076 '), { valida: true, valor: '2025008076' });
        for (const invalida of ['TESTE0001', '2025-008076', '2025.008', '12a', '1'.repeat(21), '٣٤٥']) {
            assert.equal(lerMatricula(invalida).valida, false, invalida);
        }
    });
});

describe('configuração de e-mail', () => {
    const comAmbiente = (env, fn) => {
        const chaves = ['APP_ENV', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'APP_URL'];
        const anterior = Object.fromEntries(chaves.map((k) => [k, process.env[k]]));
        for (const k of chaves) { if (k in env) process.env[k] = env[k]; else delete process.env[k]; }
        try { return fn(); } finally {
            for (const k of chaves) { if (anterior[k] === undefined) delete process.env[k]; else process.env[k] = anterior[k]; }
        }
    };
    const base = { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'estagios@example.test', SMTP_PASS: 'abcd efgh ijkl mnop', APP_URL: 'https://estagios.example.test/caminho' };

    test('produção exige SMTP autenticado e APP_URL válida', () => {
        assert.throws(() => comAmbiente({}, obterConfiguracaoEmail), /SMTP_HOST/);
        assert.throws(() => comAmbiente({ ...base, SMTP_PASS: '' }, obterConfiguracaoEmail), /SMTP_USER e SMTP_PASS/);
        assert.throws(() => comAmbiente({ ...base, APP_URL: '' }, obterConfiguracaoEmail), /Configure APP_URL/);
        assert.throws(() => comAmbiente({ ...base, APP_URL: 'não é url' }, obterConfiguracaoEmail), /URL válida/);
        assert.throws(() => comAmbiente({ ...base, APP_URL: 'ftp://exemplo' }, obterConfiguracaoEmail), /HTTP ou HTTPS/);
    });

    test('Gmail: espaços da senha de app são removidos; porta 465 usa TLS direto', () => {
        const c = comAmbiente({ ...base, SMTP_PORT: '465', SMTP_FROM: 'Estágios <estagios@example.test>' }, obterConfiguracaoEmail);
        assert.equal(c.urlAplicacao, 'https://estagios.example.test');
        assert.equal(c.remetente, 'Estágios <estagios@example.test>');
        assert.equal(c.transporte.options.auth.pass, 'abcdefghijklmnop');
        assert.equal(c.transporte.options.secure, true);
        assert.equal(c.transporte.options.port, 465);
    });

    test('desenvolvimento aceita SMTP sem autenticação (Mailpit)', () => {
        const c = comAmbiente({ APP_ENV: 'development', SMTP_HOST: 'mailpit', SMTP_PORT: '1025', APP_URL: 'http://localhost:3000' }, obterConfiguracaoEmail);
        assert.equal(c.transporte.options.auth, undefined);
        assert.equal(c.transporte.options.secure, false);
        assert.equal(c.remetente, '');
    });

    test('escaparHtml neutraliza marcação', () => {
        assert.equal(escaparHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
        assert.equal(escaparHtml(null), '');
    });
});

describe('limite semanal do horário de trabalho', () => {
    const jornada = (dias, inicio, fim) => Object.fromEntries(dias.flatMap((d) => [[`horario_inicio_${d}`, inicio], [`horario_fim_${d}`, fim]]));

    test('aceita até 30 horas na semana', () => {
        const cincoDiasDeSeis = jornada([1, 2, 3, 4, 5], '07:00', '13:00');
        assert.equal(Object.keys(validarHorarioTrabalho(['1', '2', '3', '4', '5'], cincoDiasDeSeis).horarioTrabalho).length, 5);
    });

    test('recusa a jornada que passa de 30 horas, informando o total', () => {
        const seisDias = jornada([1, 2, 3, 4, 5, 6], '07:00', '12:30');
        assert.equal(validarHorarioTrabalho(['1', '2', '3', '4', '5', '6'], seisDias).erro,
            'A jornada planejada soma 33 horas na semana; o limite é de 30 horas semanais.');
        const quase = jornada([1, 2, 3, 4, 5, 6], '07:00', '12:01');
        assert.match(validarHorarioTrabalho(['1', '2', '3', '4', '5', '6'], quase).erro, /30,1 horas/);
    });
});

describe('CPF e CNPJ', () => {
    const { cpfValido, cnpjValido, lerDocumento, formatarDocumento } = require('../../src/utils/documento');

    test('dígitos verificadores', () => {
        assert.equal(cpfValido('529.982.247-25'), true);
        assert.equal(cpfValido('529.982.247-24'), false);
        assert.equal(cpfValido('111.111.111-11'), false);
        assert.equal(cpfValido('5299822472'), false);
        assert.equal(cnpjValido('11.222.333/0001-81'), true);
        assert.equal(cnpjValido('11.222.333/0001-80'), false);
        assert.equal(cnpjValido('00000000000000'), false);
    });

    test('CPF para pessoa física, CNPJ para pessoa jurídica, pela quantidade de números', () => {
        assert.deepEqual(lerDocumento(' 529.982.247-25 '), { valido: true, digitos: '52998224725', tipo: 'cpf' });
        assert.deepEqual(lerDocumento('11222333000181'), { valido: true, digitos: '11222333000181', tipo: 'cnpj' });
        assert.deepEqual(lerDocumento('123'), { valido: false, digitos: '123', tipo: null });
        assert.equal(lerDocumento(undefined).tipo, null);
    });

    test('formatação para exibir', () => {
        assert.equal(formatarDocumento('52998224725'), '529.982.247-25');
        assert.equal(formatarDocumento('11222333000181'), '11.222.333/0001-81');
        assert.equal(formatarDocumento('123'), '123');
    });
});

describe('dados complementares do estágio', () => {
    const dadosEstagio = require('../../src/utils/dadosEstagio');
    const concedentes = require('../../src/models/concedentes');
    const professores = require('../../src/models/professores');
    const ATIVA = { id: 1, nome: 'Agro Vale', documento: '11222333000181', ativo: true };
    const INATIVA = { id: 2, nome: 'Antiga', documento: '52998224725', ativo: false };
    const original = { buscar: concedentes.buscar, perfil: professores.buscarPorUsuarioId };
    const campos = (extra = {}) => ({ ano_curso: '2', auxilio_estudantil: 'on', concedente_id: '1', tipo_estagio: 'nao_obrigatorio',
        atividades_previstas: 'Preparar mudas no viveiro e registrar a irrigação diária.', remunerado: 'on', supervisor_cpf: '529.982.247-25', ...extra });

    test.before(() => {
        concedentes.buscar = async (id) => [ATIVA, INATIVA].find((c) => c.id === Number(id)) || null;
        professores.buscarPorUsuarioId = async (id) => (Number(id) === 9 ? { cpf: '52998224725' } : { cpf: null });
    });
    test.after(() => { concedentes.buscar = original.buscar; professores.buscarPorUsuarioId = original.perfil; });

    test('estágio novo: tudo certo vira os valores gravados', async () => {
        const { erros, valores } = await dadosEstagio.validarDadosEstagio(campos(), { supervisorId: 5 });
        assert.deepEqual(erros, []);
        assert.deepEqual(valores, { anoCurso: '2', auxilioEstudantil: true, concedenteId: 1, empresa: 'Agro Vale',
            atividadesPrevistas: 'Preparar mudas no viveiro e registrar a irrigação diária.', estagioObrigatorio: false, remunerado: true, supervisorCpf: '52998224725' });
    });

    test('estágio novo: aponta cada campo que falta e a etapa dele', async () => {
        const { erros } = await dadosEstagio.validarDadosEstagio(
            { ano_curso: '', concedente_id: '', atividades_previstas: 'Apoio geral', tipo_estagio: '', supervisor_cpf: '' }, { supervisorId: 5 });
        assert.deepEqual(erros.map((e) => e.etapa), ['estagiario', 'concedente', 'concedente', 'concedente', 'concedente']);
        assert.match(erros.map((e) => e.mensagem).join(' '), /ano do curso.*concedente.*atividades previstas.*obrigatório ou não.*CPF do supervisor/);
    });

    test('obrigatório não é remunerado; concedente inativa e CPF inválido são recusados', async () => {
        const mensagens = async (extra, opcoes = { supervisorId: 5 }) => (await dadosEstagio.validarDadosEstagio(campos(extra), opcoes)).erros.map((e) => e.mensagem).join(' ');
        assert.match(await mensagens({ tipo_estagio: 'obrigatorio' }), /obrigatório não é remunerado/);
        assert.match(await mensagens({ concedente_id: '2' }), /concedente ativa/);
        assert.match(await mensagens({ supervisor_cpf: '111.111.111-11' }), /CPF do supervisor não é válido/);
        // CPF já no cadastro do supervisor dispensa digitar de novo
        assert.equal(await mensagens({ supervisor_cpf: '' }, { supervisorId: 9 }), '');
        // sem supervisor, não há CPF a pedir
        assert.equal(await mensagens({ supervisor_cpf: '' }, { supervisorId: null }), '');
    });

    test('edição: em branco mantém o atual, e a concedente inativa que já era do estágio continua valendo', async () => {
        const atual = { ano_curso: '3', concedente_id: 2, empresa: 'Antiga', atividades_previstas: 'Já descritas anteriormente pelo setor.', estagio_obrigatorio: true };
        const { erros, valores } = await dadosEstagio.validarDadosEstagio(
            { ano_curso: '', concedente_id: '2', atividades_previstas: '', tipo_estagio: '' }, { exigir: false, atual });
        assert.deepEqual(erros, []);
        assert.equal(valores.anoCurso, '3');
        assert.equal(valores.empresa, 'Antiga');
        assert.equal(valores.estagioObrigatorio, true);
        assert.equal(valores.remunerado, false);

        const legado = await dadosEstagio.validarDadosEstagio({ concedente_id: '' }, { exigir: false, atual: { empresa: 'Sem cadastro' } });
        assert.deepEqual([legado.erros, legado.valores.empresa, legado.valores.concedenteId], [[], 'Sem cadastro', null]);
    });

    test('campos do formulário a partir do estágio gravado', () => {
        assert.deepEqual(dadosEstagio.camposDoAluno({ ano_curso: 'integralizado', auxilio_estudantil: true, concedente_id: 4, estagio_obrigatorio: false, remunerado: true }),
            { ano_curso: 'integralizado', auxilio_estudantil: 'on', concedente_id: '4', atividades_previstas: '', tipo_estagio: 'nao_obrigatorio', remunerado: 'on', supervisor_cpf: '' });
        assert.equal(dadosEstagio.rotuloAno('integralizado'), 'Finalizado (integralizado)');
        // os cursos superiores vão até o 5º ano
        assert.equal(dadosEstagio.lerCampos({ ano_curso: '5' }).ano_curso, '5');
        assert.equal(dadosEstagio.lerCampos({ ano_curso: '6', tipo_estagio: 'outro', concedente_id: 'x' }).ano_curso, '');
    });
});
