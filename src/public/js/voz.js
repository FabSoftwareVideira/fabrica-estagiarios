// "Falar a atividade": grava até 1 minuto, envia ao sistema e preenche o formulário
// para a pessoa conferir. Nada é salvo aqui.
document.addEventListener('DOMContentLoaded', () => {
    const area = document.querySelector('[data-voz]');
    if (!area || !window.MediaRecorder || !navigator.mediaDevices) return;

    const LIMITE = 60;
    const botao = area.querySelector('[data-voz-botao]');
    const rotulo = area.querySelector('[data-voz-rotulo]');
    const cancelar = area.querySelector('[data-voz-cancelar]');
    const tempo = area.querySelector('[data-voz-tempo]');
    const aviso = area.querySelector('[data-voz-aviso]');
    const campo = (id) => document.getElementById(id);
    let gravador = null;
    let relogio = null;
    let descartar = false;
    let horarioDaVoz = false;

    area.hidden = false;

    function mostrar(estado, mensagem = '') {
        area.dataset.estado = estado;
        botao.disabled = estado === 'enviando' || estado === 'abrindo';
        cancelar.hidden = estado !== 'gravando';
        tempo.hidden = estado !== 'gravando';
        rotulo.textContent = { gravando: 'Parar e preencher', enviando: 'Entendendo a sua fala…', abrindo: 'Abrindo o microfone…' }[estado] || 'Falar a atividade';
        aviso.textContent = mensagem;
    }

    function definir(id, valor, evento) {
        campo(id).value = valor;
        campo(id).dispatchEvent(new Event(evento, { bubbles: true }));
    }

    function preencher(dados) {
        // outra gravação sem horário não herda o da anterior
        if (horarioDaVoz && !dados.hora_inicio) {
            definir('hora_inicio', '', 'input');
            definir('hora_fim', '', 'input');
            campo('data').dispatchEvent(new Event('change', { bubbles: true }));
        }
        horarioDaVoz = Boolean(dados.hora_inicio);
        // o dia vem primeiro: ao mudar, ele traz o horário da escala
        if (dados.data || dados.conferir.includes('dia')) definir('data', dados.data, 'change');
        if (dados.hora_inicio || dados.conferir.includes('horario')) {
            definir('hora_inicio', dados.hora_inicio, 'input');
            definir('hora_fim', dados.hora_fim, 'input');
        }
        definir('descricao', dados.descricao, 'input');
        const faltou = dados.conferir.map((item) => (item === 'dia' ? 'o dia' : 'o horário')).join(' e ');
        mostrar('pronto', `Entendi: “${dados.texto}” ${faltou ? `Não tive certeza sobre ${faltou}: preencha abaixo.` : 'Confira os campos antes de salvar.'}`);
    }

    async function enviar(audio) {
        mostrar('enviando');
        try {
            const resposta = await fetch('/aluno/nova-atividade/voz', { method: 'POST', headers: { 'Content-Type': audio.type }, body: audio });
            const dados = await resposta.json();
            if (!resposta.ok) throw new Error(dados.erro);
            preencher(dados);
        } catch (erro) {
            // resposta que não é JSON (sessão encerrada, por exemplo) ou sem conexão
            const conhecida = !(erro instanceof SyntaxError || erro instanceof TypeError) && erro.message;
            mostrar('erro', conhecida || 'Não foi possível enviar a gravação. Atualize a página ou preencha o formulário.');
        }
    }

    async function gravar() {
        mostrar('abrindo');
        let microfone;
        try {
            microfone = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
            mostrar('erro', 'Não foi possível usar o microfone. Libere o acesso no navegador ou preencha o formulário.');
            return;
        }
        const partes = [];
        descartar = false;
        gravador = new MediaRecorder(microfone, { audioBitsPerSecond: 48000 });
        gravador.addEventListener('dataavailable', ({ data }) => partes.push(data));
        gravador.addEventListener('stop', () => {
            clearInterval(relogio);
            microfone.getTracks().forEach((faixa) => faixa.stop());
            const tipo = gravador.mimeType || 'audio/webm';
            gravador = null;
            if (descartar) mostrar('inicio');
            else enviar(new Blob(partes, { type: tipo }));
        });
        gravador.start();

        let segundos = 0;
        tempo.textContent = `0 de ${LIMITE} s`;
        relogio = setInterval(() => {
            segundos += 1;
            tempo.textContent = `${segundos} de ${LIMITE} s`;
            if (segundos >= LIMITE && gravador) gravador.stop();
        }, 1000);
        mostrar('gravando', 'Gravando. Diga o dia, o horário e o que você fez.');
    }

    botao.addEventListener('click', () => (gravador ? gravador.stop() : gravar()));
    cancelar.addEventListener('click', () => {
        descartar = true;
        if (gravador) gravador.stop();
    });
});
