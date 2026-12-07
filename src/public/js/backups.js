// Administração > Backups, na homologação: envia o arquivo .dump baixado da produção.
document.querySelectorAll('[data-importar-backup]').forEach((form) => {
    const botao = form.querySelector('button');
    const aviso = form.querySelector('[data-importar-aviso]');
    form.addEventListener('submit', async (evento) => {
        evento.preventDefault();
        const arquivo = form.querySelector('input[type="file"]').files[0];
        if (!arquivo) return;
        botao.disabled = true;
        aviso.textContent = 'Enviando o arquivo…';
        try {
            const resposta = await fetch(form.action, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: arquivo });
            const dados = await resposta.json();
            if (dados.ok) return window.location.reload();
            aviso.textContent = dados.mensagem;
        } catch {
            aviso.textContent = 'Não foi possível enviar o arquivo. Tente de novo.';
        }
        botao.disabled = false;
    });
});
