(() => {
    const catalogo = document.querySelector('[data-catalogo-ficha]');
    const form = document.querySelector('form[data-wizard]');
    if (!catalogo || !form) return;
    const cargas = JSON.parse(catalogo.dataset.catalogoFicha);
    const campo = nome => form.elements.namedItem(nome);
    const simplificar = nome => String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
    const orientador = campo('orientador_nome');
    const listaOrientadores = campo('orientador_id');
    const anosPorCurso = JSON.parse(catalogo.dataset.anosCurso);
    const supervisor = campo('supervisor_id');
    const empresa = campo('concedente_nome');

    function iniciarSugestoes(input, itens, aoSelecionar, { normalizar = simplificar, valor = item => item.nome, exigeTermo = false } = {}) {
        const menu = document.getElementById(input.getAttribute('aria-controls'));
        let resultados = [];
        let ativo = -1;

        function fechar() {
            menu.hidden = true;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            ativo = -1;
        }

        function escolher(item) {
            input.value = valor(item);
            aoSelecionar(item);
            fechar();
        }

        function atualizar() {
            const termos = normalizar(input.value).split(' ').filter(Boolean);
            if (exigeTermo && !termos.length) {
                resultados = [];
                menu.replaceChildren();
                fechar();
                return;
            }
            resultados = itens().filter(item => {
                const texto = normalizar(item.busca || item.rotulo || item.nome);
                return termos.every(termo => texto.includes(termo));
            }).slice(0, 25);
            menu.replaceChildren(...resultados.map((item, indice) => {
                const opcao = document.createElement('div');
                opcao.id = menu.id + '-' + indice;
                opcao.setAttribute('role', 'option');
                opcao.setAttribute('aria-selected', 'false');
                opcao.textContent = item.rotulo || item.nome;
                opcao.addEventListener('mousedown', evento => evento.preventDefault());
                opcao.addEventListener('click', () => escolher(item));
                return opcao;
            }));
            fechar();
            if (!resultados.length) return;
            menu.style.setProperty('--posicao-sugestoes', (input.offsetTop + input.offsetHeight + 4) + 'px');
            menu.hidden = false;
            input.setAttribute('aria-expanded', 'true');
        }

        input.addEventListener('focus', atualizar);
        input.addEventListener('click', atualizar);
        input.addEventListener('input', atualizar);
        input.addEventListener('blur', fechar);
        input.addEventListener('keydown', evento => {
            if (evento.key === 'Escape') { fechar(); return; }
            if (evento.key === 'Enter' && !menu.hidden && ativo !== -1) {
                evento.preventDefault();
                escolher(resultados[ativo]);
                return;
            }
            if (!['ArrowDown', 'ArrowUp'].includes(evento.key)) return;
            if (menu.hidden) atualizar();
            if (menu.hidden) return;
            evento.preventDefault();
            const passo = evento.key === 'ArrowDown' ? 1 : -1;
            ativo = ativo === -1 && passo === -1 ? resultados.length - 1 : (ativo + passo + resultados.length) % resultados.length;
            Array.from(menu.children).forEach((opcao, indice) => opcao.setAttribute('aria-selected', String(indice === ativo)));
            input.setAttribute('aria-activedescendant', menu.children[ativo].id);
            menu.children[ativo].scrollIntoView({ block: 'nearest' });
        });
        return fechar;
    }

    function filtrarSupervisores() {
        const nome = simplificar(empresa.value);
        let mudou = false;
        supervisor.querySelectorAll('option[data-empresas]').forEach(opcao => {
            const associada = Boolean(nome && JSON.parse(opcao.dataset.empresas).some(e => simplificar(e) === nome));
            if (!associada && opcao.selected) { supervisor.value = ''; mudou = true; }
            opcao.hidden = !associada;
            opcao.disabled = !associada;
        });
        supervisor.querySelectorAll('optgroup').forEach(grupo => { grupo.hidden = [...grupo.children].every(opcao => opcao.hidden); });
        if (mudou) supervisor.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const orgaoExpedidor = campo('ficha_orgao');
    if (orgaoExpedidor) {
        const orgaos = ['SSP / SC', 'Polícia Científica de Santa Catarina', 'Departamento Estadual de Trânsito'];
        iniciarSugestoes(orgaoExpedidor, () => orgaos.map(nome => ({ nome })), () => {});
    }

    if (orientador) {
        const professores = JSON.parse(orientador.closest('[data-professores]').dataset.professores);
        const alterarId = id => {
            listaOrientadores.value = id;
            listaOrientadores.dispatchEvent(new Event('change', { bubbles: true }));
        };
        orientador.addEventListener('input', () => alterarId(''));
        iniciarSugestoes(orientador, () => professores, professor => {
            alterarId(String(professor.id));
            orientador.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }
    const concedentes = JSON.parse(empresa.closest('[data-concedentes-ficha]').dataset.concedentesFicha);
    const referencia = campo('concedente_referencia');
    const documentoConcedente = campo('concedente_documento');
    const numeroConvenio = form.querySelector('[data-convenio-ficha]');
    const dicaDocumento = form.querySelector('[data-documento-ficha-dica]');
    const avisoVinculo = form.querySelector('[data-vinculo-concedente]');
    const normalizarDocumento = valor => String(valor || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    let vinculo = concedentes.find(c => String(c.id) === referencia.value);
    let nomeAutomatico = '';
    let documentoAutomatico = vinculo?.documento || '';
    let tentativa = 0;
    let espera;

    function exibirConvenio(numero) {
        numeroConvenio.value = numero || '';
        numeroConvenio.closest('[data-convenio-info]').hidden = !numero;
    }

    function mostrarVinculo(mensagem) {
        avisoVinculo.textContent = mensagem || '';
        avisoVinculo.hidden = !mensagem;
        if (!documentoConcedente) return;
        documentoConcedente.required = !vinculo;
        const cpfOculto = vinculo?.cpfMascarado && !documentoConcedente.value ? vinculo.cpfMascarado : '';
        documentoConcedente.placeholder = cpfOculto || '';
        dicaDocumento.textContent = cpfOculto ? 'CPF cadastrado: ' + cpfOculto
            : 'Digite o documento para buscar ou informe os dados de uma nova concedente.';
    }

    function cancelarConsulta() {
        clearTimeout(espera);
        tentativa++;
    }

    function desvincular(origem) {
        if (origem === 'nome' && documentoConcedente?.value && documentoConcedente.value === documentoAutomatico) documentoConcedente.value = '';
        if (origem === 'documento' && empresa.value === nomeAutomatico) empresa.value = '';
        referencia.value = '';
        documentoAutomatico = '';
        nomeAutomatico = '';
        vinculo = null;
        exibirConvenio('');
        mostrarVinculo('');
    }

    function selecionarConcedente(escolhida, origem) {
        cancelarConsulta();
        vinculo = escolhida;
        referencia.value = String(escolhida.id);
        empresa.value = escolhida.nome;
        nomeAutomatico = origem === 'documento' ? escolhida.nome : '';
        if (documentoConcedente && origem === 'nome') documentoConcedente.value = escolhida.documento || '';
        documentoAutomatico = origem === 'nome' ? documentoConcedente?.value || '' : '';
        exibirConvenio(escolhida.convenio);
        mostrarVinculo(origem === 'documento' ? 'Nome preenchido pelo documento informado.' : 'Documento vinculado pelo nome selecionado.');
        filtrarSupervisores();
    }

    empresa.addEventListener('input', () => {
        cancelarConsulta();
        if (!vinculo || simplificar(empresa.value) !== simplificar(vinculo.nome)) desvincular('nome');
    });
    empresa.addEventListener('change', () => {
        const nome = simplificar(empresa.value);
        const iguais = nome ? concedentes.filter(c => simplificar(c.nome) === nome) : [];
        if (!vinculo && iguais.length === 1) selecionarConcedente(iguais[0], 'nome');
    });
    iniciarSugestoes(empresa, () => concedentes, escolhida => selecionarConcedente(escolhida, 'nome'), { exigeTermo: true });

    if (documentoConcedente) {
        documentoConcedente.addEventListener('input', () => {
            cancelarConsulta();
            if (!vinculo || normalizarDocumento(documentoConcedente.value) !== normalizarDocumento(vinculo.documento)) desvincular('documento');
            const documento = normalizarDocumento(documentoConcedente.value);
            const jaConhecida = documento && concedentes.find(c => c.documento && normalizarDocumento(c.documento) === documento);
            if (jaConhecida) {
                documentoConcedente.value = jaConhecida.documento;
                selecionarConcedente(jaConhecida, 'documento');
                return;
            }
            const url = documentoConcedente.dataset.consultaUrl;
            if (!url || !/^(?:\d{11}|[A-Z0-9]{12}\d{2})$/.test(documento)) return;
            const atual = tentativa;
            espera = setTimeout(async () => {
                try {
                    const resposta = await fetch(url, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documento }),
                    });
                    if (resposta.status !== 200 || atual !== tentativa) return;
                    const cadastro = await resposta.json();
                    if (atual !== tentativa || normalizarDocumento(documentoConcedente.value) !== documento) return;
                    const divulgado = concedentes.find(c => c.id === cadastro.id);
                    selecionarConcedente({ ...divulgado, ...cadastro, documento: documentoConcedente.value }, 'documento');
                } catch {
                    // A busca é auxiliar; o preenchimento manual continua disponível.
                }
            }, 280);
        });
        iniciarSugestoes(documentoConcedente, () => {
            return concedentes.filter(c => c.documento).map(c => ({ ...c, busca: c.documento, rotulo: c.documento + ' — ' + c.nome }));
        }, escolhida => selecionarConcedente(escolhida, 'documento'), { normalizar: normalizarDocumento, valor: item => item.documento, exigeTermo: true });
    }
    mostrarVinculo(vinculo ? 'Dados vinculados ao cadastro da concedente.' : '');

    empresa.addEventListener('input', filtrarSupervisores);
    empresa.addEventListener('change', filtrarSupervisores);
    filtrarSupervisores();
    const semestre = campo('semestre_curso');
    const carga = campo('carga_horaria');
    const remunerado = campo('remunerado');
    const dispensa = campo('dispensa_transporte');
    const selecionado = nome => form.querySelector('[name="' + nome + '"]:checked')?.value;

    function mostrarCampo(seletor, nome, mostrar) {
        form.querySelector(seletor).hidden = !mostrar;
        campo(nome).disabled = !mostrar;
        campo(nome).required = mostrar;
    }

    const blocoPedagogia = form.querySelector('[data-ficha-pedagogia]');
    if (blocoPedagogia) {
        const escolas = JSON.parse(blocoPedagogia.dataset.escolas);
        const etapa = campo('pedagogia_etapa');
        const rede = campo('pedagogia_tipo');
        const nomeEscola = campo('pedagogia_escola');
        const endereco = campo('pedagogia_endereco');
        let enderecoAutomatico = '';
        const escolasDaRede = () => escolas.filter(escola => 'Escola ' + escola.rede === rede.value);
        function preencherEndereco(escola) {
            enderecoAutomatico = escola ? escola.endereco + ', ' + escola.municipio + '/SC, CEP ' + escola.cep : '';
            endereco.value = enderecoAutomatico;
        }
        const fecharEscolas = iniciarSugestoes(nomeEscola, () => escolasDaRede().map(escola => ({
            ...escola, rotulo: escola.nome + ' — ' + escola.municipio,
        })), preencherEndereco);

        function atualizarEndereco() {
            if (endereco.value && endereco.value !== enderecoAutomatico) return;
            const candidatas = escolasDaRede().filter(escola => simplificar(escola.nome) === simplificar(nomeEscola.value));
            preencherEndereco(candidatas.length === 1 ? candidatas[0] : null);
        }

        function atualizarDisponibilidadeEscola() {
            const liberar = !blocoPedagogia.disabled && Boolean(etapa.value && rede.value);
            nomeEscola.disabled = !liberar;
            if (!liberar) fecharEscolas();
        }

        function atualizarPedagogia() {
            const curso = selecionado('curso') || catalogo.dataset.cursoEstudante;
            const mostrar = /pedagogia/i.test(curso);
            blocoPedagogia.hidden = !mostrar;
            blocoPedagogia.disabled = !mostrar;
            // O resumo do formulário verifica a propriedade disabled de cada campo.
            blocoPedagogia.querySelectorAll('input, select, textarea').forEach(campo => { campo.disabled = !mostrar; });
            atualizarDisponibilidadeEscola();
        }

        etapa.addEventListener('change', atualizarDisponibilidadeEscola);
        rede.addEventListener('change', () => {
            fecharEscolas();
            atualizarDisponibilidadeEscola();
            if (!nomeEscola.disabled) atualizarEndereco();
        });
        nomeEscola.addEventListener('input', atualizarEndereco);
        nomeEscola.addEventListener('change', atualizarEndereco);
        form.addEventListener('change', ({ target }) => { if (target.name === 'curso') atualizarPedagogia(); });
        atualizarEndereco();
        atualizarPedagogia();
    }

    function atualizarFase() {
        const curso = selecionado('curso') || catalogo.dataset.cursoEstudante;
        const limite = anosPorCurso[curso] || Number(catalogo.dataset.limiteAnos);
        form.querySelectorAll('[name="ano_curso"]').forEach(opcao => {
            const ocultar = Number(opcao.value) > limite;
            opcao.closest('label').hidden = ocultar;
            opcao.disabled = ocultar;
            if (ocultar) opcao.checked = false;
        });
        const ano = selecionado('ano_curso');
        // os cursos técnicos integrados são anuais: sem semestre nem fase
        const anual = /integrado/i.test(curso || '');
        mostrarCampo('[data-campo-semestre]', 'semestre_curso', ano !== 'integralizado' && !anual);
        if (semestre.disabled) semestre.value = '';
        const fase = ano && semestre.value ? (Number(ano) - 1) * 2 + Number(semestre.value) : 0;
        form.querySelector('[data-fase-curso]').textContent = ano === 'integralizado'
            ? 'Curso finalizado — integralizado.'
            : anual ? (ano ? ano + 'º ano (curso anual).' : 'Selecione o ano em curso.')
                : fase ? fase + 'ª fase (' + ano + 'º ano, ' + semestre.value + 'º semestre).'
                    : 'Selecione o ano e o semestre para ver a fase.';
    }

    let eraAutomatico = false;
    let cargaManual = '';
    function atualizarModalidade(sugerirCarga) {
        const automatico = selecionado('tipo_estagio') === 'nao_obrigatorio';
        if (automatico && !eraAutomatico) cargaManual = carga.value;
        if (!automatico && eraAutomatico) carga.value = cargaManual;
        if (!automatico && (sugerirCarga || !carga.value)) {
            const curso = selecionado('curso') || catalogo.dataset.cursoEstudante;
            carga.value = cargas[curso] ?? '';
        }
        carga.readOnly = automatico;
        carga.required = !automatico;
        eraAutomatico = automatico;
        form.querySelector('[data-carga-instrucao]').textContent = automatico
            ? 'Calculada com as datas e horários da próxima etapa.'
            : 'A carga sugerida vem do curso e pode ser ajustada.';

        if (automatico) remunerado.checked = true;
        remunerado.disabled = automatico;
        mostrarCampo('[data-campo-bolsa]', 'valor_bolsa', automatico || remunerado.checked);
        form.querySelector('[data-transporte-ficha]').hidden = !automatico;
        dispensa.disabled = !automatico;
        mostrarCampo('[data-campo-transporte]', 'valor_transporte', automatico && !dispensa.checked);
        mostrarCampo('[data-campo-dispensa]', 'motivo_dispensa', automatico && dispensa.checked);
    }

    function formatarDocumento(valor) {
        const limpo = valor.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 14);
        const cnpj = /[A-Z]/.test(limpo) || limpo.length > 11;
        const grupos = cnpj ? [[0, 2, ''], [2, 5, '.'], [5, 8, '.'], [8, 12, '/'], [12, 14, '-']]
            : [[0, 3, ''], [3, 6, '.'], [6, 9, '.'], [9, 11, '-']];
        return grupos.filter(([a]) => limpo.length > a).map(([a, b, separador]) => separador + limpo.slice(a, b)).join('');
    }

    form.addEventListener('change', ({ target }) => {
        if (['curso', 'aluno_id', 'ano_curso', 'semestre_curso'].includes(target.name)) atualizarFase();
        if (['curso', 'tipo_estagio', 'remunerado', 'dispensa_transporte'].includes(target.name)) atualizarModalidade(target.name === 'curso');
    });
    campo('concedente_documento')?.addEventListener('input', ({ target }) => { target.value = formatarDocumento(target.value); });
    const matricula = campo('matricula');
    if (matricula?.minLength === 10) {
        matricula.addEventListener('input', () => { matricula.value = matricula.value.replace(/\D/g, ''); });
    }
    atualizarFase();
    atualizarModalidade(false);
})();
