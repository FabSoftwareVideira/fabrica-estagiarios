// Backups do banco (só administrador).
// Mesma pasta e formato do container de backup; ver src/services/backups.js.
const { setFlash } = require('../../middleware/auth');
const backups = require('../../services/backups');
const { emHomologacao } = require('../../config/ambiente');
const { executarMigracoes } = require('../../scripts/runMigrations');

const VOLTAR_BACKUPS = '/professor/administracao/backups';

const MENSAGENS_BACKUP = {
    ocupado: 'Já há um backup ou uma restauração em andamento. Tente de novo em instantes.',
    sem_pasta: 'A pasta de backups não está disponível neste servidor.',
    sem_ferramenta: 'As ferramentas do PostgreSQL (pg_dump, pg_restore, psql) não estão instaladas no servidor do sistema.',
};

function listar(req, res) {
    res.render('professor_backups', {
        backups: backups.listar(), pasta: backups.situacaoDaPasta(), ocupado: backups.ocupado(),
        homologacao: emHomologacao(),
        retencao: Number(process.env.BACKUP_RETENCAO_DIAS) || 14, hora: process.env.BACKUP_HORA || '03:00',
    });
}

async function criar(req, res) {
    try {
        const criado = await backups.criar();
        setFlash(req, 'success', `Backup criado: ${criado.nome} (${criado.tamanho}).`);
    } catch (e) {
        console.error('[backups] falha ao criar backup:', e.message);
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || `Não foi possível criar o backup: ${e.message}`);
    }
    res.redirect(VOLTAR_BACKUPS);
}

// Só na homologação: recebe o .dump baixado da produção (application/octet-stream).
async function importar(req, res) {
    if (!emHomologacao()) return res.status(404).json({ ok: false, mensagem: 'Disponível só na homologação.' });
    try {
        const importado = await backups.importar(req);
        setFlash(req, 'success', `Arquivo recebido: ${importado.nome} (${importado.tamanho}). Agora use "Restaurar" para carregar os dados, já anonimizados.`);
        return res.json({ ok: true });
    } catch (e) {
        console.error('[backups] falha ao importar:', e.message);
        // o resto do envio é descartado para o navegador receber a resposta
        if (!res.destroyed) res.status(422).json({ ok: false, mensagem: MENSAGENS_BACKUP[e.codigo] || (e.codigo === 'invalido' ? e.message : 'Não foi possível receber o arquivo.') });
        return undefined;
    }
}

function baixar(req, res) {
    const arquivo = backups.caminho(req.params.nome);
    if (!arquivo) return res.status(404).send('Backup não encontrado.');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.download(arquivo, req.params.nome);
}

async function restaurar(req, res) {
    // confirmação digitada, como no terminal: evita restaurar com um clique por engano
    if (String(req.body.confirmacao || '').trim().toUpperCase() !== 'RESTAURAR') {
        setFlash(req, 'error', 'Para restaurar, digite RESTAURAR no campo de confirmação.');
        return res.redirect(VOLTAR_BACKUPS);
    }
    try {
        const r = await backups.restaurar(req.params.nome, { aplicarMigracoes: executarMigracoes });
        // no banco restaurado este id pode ser de outra pessoa: nesse caso, entra de novo
        if (!await backups.mesmaPessoa(req.session.user)) return req.session.destroy(() => res.redirect('/login'));
        setFlash(req, 'success', `Banco restaurado de ${req.params.nome}: ${r.usuarios} usuários e ${r.estagiarios} estagiários. `
            + `O estado anterior foi guardado em ${r.anterior}; para desfazer, restaure esse arquivo.`);
    } catch (e) {
        console.error('[backups] falha ao restaurar:', e.message);
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || (e.codigo ? e.message : `A restauração não foi concluída: ${e.message}`));
    }
    res.redirect(VOLTAR_BACKUPS);
}

function excluir(req, res) {
    try {
        const excluido = backups.excluir(req.params.nome);
        setFlash(req, excluido ? 'success' : 'error', excluido ? 'Backup excluído.' : 'Backup não encontrado.');
    } catch (e) {
        setFlash(req, 'error', MENSAGENS_BACKUP[e.codigo] || e.message);
    }
    res.redirect(VOLTAR_BACKUPS);
}

module.exports = { listar, criar, importar, baixar, restaurar, excluir };
