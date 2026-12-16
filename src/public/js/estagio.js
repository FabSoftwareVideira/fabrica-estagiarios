// Formulários do estágio: responsáveis, máscara de CPF/CNPJ e etapa da concedente.
// CPF e CNPJ formatados enquanto se digita. data-mascara="cpf" aceita só CPF;
// "cpf-cnpj" vira CNPJ a partir do 12º número. O servidor aceita com ou sem pontuação.
function formatarDocumento(valor, tipo) {
    const d = String(valor).replace(/\D/g, '').slice(0, tipo === 'cpf' ? 11 : 14);
    // [início, fim, separador antes do trecho]
    const trechos = d.length <= 11
        ? [[0, 3, ''], [3, 6, '.'], [6, 9, '.'], [9, 11, '-']]
        : [[0, 2, ''], [2, 5, '.'], [5, 8, '.'], [8, 12, '/'], [12, 14, '-']];
    return trechos.map(([inicio, fim, separador]) => (d.length > inicio ? separador + d.slice(inicio, fim) : '')).join('');
}

function iniciarMascaraDocumento(campo) {
    const tipo = campo.dataset.mascara;
    const aplicar = () => {
        const posicaoNoFim = campo.selectionStart === campo.value.length;
        campo.value = formatarDocumento(campo.value, tipo);
        if (posicaoNoFim) campo.setSelectionRange(campo.value.length, campo.value.length);
    };
    campo.addEventListener('input', aplicar);
    if (campo.value) aplicar();
}

// Etapa da concedente no formulário do estágio: documento da concedente escolhida,
// CPF do supervisor (já preenchido quando está no cadastro dele), remuneração
// travada no estágio obrigatório e contador das atividades previstas.
function formatarNomeSupervisor(valor) {
    return String(valor || '').toLocaleLowerCase('pt-BR')
        .replace(/(^|[\s'’\-])(\p{L})/gu, (_, separador, inicial) => separador + inicial.toLocaleUpperCase('pt-BR'));
}

function temDoisNomesSupervisor(valor) {
    const nomes = String(valor || '').trim().split(/\s+/);
    return nomes.length >= 2 && nomes.every(nome => /^\p{L}[\p{L}\p{M}'’\-]*$/u.test(nome));
}

function iniciarCamposEstagio(bloco) {
    const form = bloco.closest('form') || document;
    const concedente = bloco.querySelector('[data-concedente-select]');
    const documento = bloco.querySelector('[data-concedente-documento]');
    const atualizarDocumento = () => {
        const opcao = concedente.options[concedente.selectedIndex];
        documento.textContent = opcao && opcao.dataset.documento ? (opcao.dataset.documento.length > 14 ? 'CNPJ ' : 'CPF ') + opcao.dataset.documento : '';
    };
    if (concedente) {
        concedente.addEventListener('change', atualizarDocumento);
        atualizarDocumento();
    }

    const supervisor = bloco.querySelector('[data-supervisor-select]');
    const caixaCpf = bloco.querySelector('[data-supervisor-cpf]');
    const cpf = caixaCpf.querySelector('input');
    const exigirCpf = concedente ? concedente.required : true;
    let cpfAutomatico = '';
    // supervisor sem cadastro: some a lista e aparecem os campos dele (com o CPF)
    const marcaNovo = bloco.querySelector('[data-supervisor-novo]');
    const camposNovo = bloco.querySelector('[data-supervisor-novo-campos]');
    const exigirSupervisor = supervisor.required;
    const nomeSupervisor = camposNovo?.querySelector('[name="supervisor_novo_nome"]');
    const atualizarNomeSupervisor = () => {
        const formatado = formatarNomeSupervisor(nomeSupervisor.value);
        if (formatado !== nomeSupervisor.value) {
            const inicio = nomeSupervisor.selectionStart;
            const fim = nomeSupervisor.selectionEnd;
            nomeSupervisor.value = formatado;
            nomeSupervisor.setSelectionRange(inicio, fim);
        }
        nomeSupervisor.setCustomValidity(nomeSupervisor.value.trim() && !temDoisNomesSupervisor(nomeSupervisor.value)
            ? 'Informe pelo menos dois nomes para o supervisor.' : '');
    };
    if (nomeSupervisor) {
        nomeSupervisor.addEventListener('input', atualizarNomeSupervisor);
        atualizarNomeSupervisor();
    }
    const atualizarSupervisor = (trocou) => {
        const novo = Boolean(marcaNovo && marcaNovo.checked);
        if (camposNovo) {
            camposNovo.hidden = !novo;
            camposNovo.querySelectorAll('input').forEach((campo) => {
                campo.disabled = !novo;
                campo.required = novo && campo.name !== 'supervisor_novo_funcao';
            });
            supervisor.disabled = novo;
            supervisor.required = !novo && exigirSupervisor;
        }
        const opcao = supervisor.options[supervisor.selectedIndex];
        // CPF já cadastrado: só o setor de estágios vê e altera; não precisa informar de novo
        const escolhido = novo || (Boolean(supervisor.value) && !(opcao && 'cpfCadastrado' in opcao.dataset));
        caixaCpf.hidden = !escolhido;
        cpf.disabled = !escolhido;
        cpf.required = escolhido && (exigirCpf || novo);
        if (novo) return;
        // traz o CPF do cadastro do supervisor, sem apagar o que a pessoa digitou
        if (trocou && escolhido && (!cpf.value || cpf.value === cpfAutomatico)) {
            cpfAutomatico = (opcao && opcao.dataset.cpf) || '';
            cpf.value = cpfAutomatico;
        }
    };
    supervisor.addEventListener('change', () => atualizarSupervisor(true));
    if (marcaNovo) marcaNovo.addEventListener('change', () => atualizarSupervisor(false));
    atualizarSupervisor(!cpf.value);

    // o tipo do estágio pode ficar em outra etapa do formulário (ver estagio-tipo-campos.ejs)
    const remunerado = form.querySelector('[data-remunerado] input');
    const aviso = form.querySelector('[data-remunerado-aviso]');
    const atualizarTipo = () => {
        const tipo = form.querySelector('input[name="tipo_estagio"]:checked');
        if (bloco.hasAttribute('data-ficha-concedente')) return;
        const obrigatorio = Boolean(tipo && tipo.value === 'obrigatorio');
        if (obrigatorio) remunerado.checked = false;
        remunerado.disabled = obrigatorio;
        aviso.hidden = !obrigatorio;
    };
    form.querySelectorAll('input[name="tipo_estagio"]').forEach((r) => r.addEventListener('change', atualizarTipo));
    atualizarTipo();

    const atividades = form.querySelector('[data-limite-contador]');
    const saida = form.querySelector('[data-contador-saida]');
    const contar = () => { saida.textContent = `${atividades.value.length}/${atividades.maxLength} caracteres.`; };
    atividades.addEventListener('input', contar);
    contar();
}

if (typeof module === 'object' && module.exports) {
    module.exports = { formatarNomeSupervisor, temDoisNomesSupervisor };
} else document.addEventListener('DOMContentLoaded', () => {
    const nomeOrientador = document.getElementById('orientador-nome');
    if (nomeOrientador) {
        const atualizarNomeOrientador = () => {
            const nome = formatarNomeSupervisor(nomeOrientador.value);
            if (nome !== nomeOrientador.value) {
                const { selectionStart, selectionEnd } = nomeOrientador;
                nomeOrientador.value = nome;
                nomeOrientador.setSelectionRange(selectionStart, selectionEnd);
            }
            nomeOrientador.setCustomValidity(nome.trim() && !temDoisNomesSupervisor(nome)
                ? 'Informe pelo menos duas palavras no nome do professor orientador.' : '');
        };
        nomeOrientador.addEventListener('input', atualizarNomeOrientador);
        nomeOrientador.addEventListener('change', atualizarNomeOrientador);
        atualizarNomeOrientador();
    }

    // impede supervisor e orientador de serem o mesmo professor
    // (checagem "de verdade" fica no servidor, isso aqui é só feedback rápido)
    const supervisorSelect = document.getElementById('supervisor');
    const orientadorSelect = document.getElementById('orientador');

    if (supervisorSelect && orientadorSelect) {
        const form = supervisorSelect.closest('form');
        const orientadorVisivel = document.getElementById('orientador-nome') || orientadorSelect;

        const validarMesmoProfessor = () => {
            const mesmo = supervisorSelect.value && supervisorSelect.value === orientadorSelect.value;
            orientadorVisivel.setCustomValidity(mesmo ? 'Supervisor e orientador não podem ser o mesmo professor.' : '');
            return !mesmo;
        };

        supervisorSelect.addEventListener('change', validarMesmoProfessor);
        orientadorSelect.addEventListener('change', validarMesmoProfessor);

        if (form) {
            form.addEventListener('submit', (e) => {
                // botões secundários (ex.: "Arquivar") não devem ser bloqueados por essa checagem
                const submitter = e.submitter;
                if (submitter && submitter.formNoValidate) return;

                if (!validarMesmoProfessor()) {
                    e.preventDefault();
                    orientadorVisivel.reportValidity();
                }
            });
        }
    }

    document.querySelectorAll('[data-mascara]').forEach(iniciarMascaraDocumento);
    document.querySelectorAll('[data-estagio-concedente]').forEach(iniciarCamposEstagio);
});
