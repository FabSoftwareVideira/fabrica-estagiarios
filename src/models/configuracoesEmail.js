// E-mails automáticos que a gestão (administrador e setor de estágios) liga e
// desliga na tela "E-mails automáticos". O relatório semanal tem configuração
// própria (relatorioSemanal.js) e aparece na mesma tela.
const { pool } = require('../config/database');

const TIPOS_EMAIL = [
    {
        chave: 'estagio_aprovar',
        titulo: 'Estágio para aprovar',
        quando: 'Quando o estudante envia o cadastro do estágio ou troca o orientador escolhido.',
        para: 'Orientador escolhido pelo estudante',
        conteudo: 'Link para revisar e aprovar o estágio. O setor de estágios vê o destaque nas telas.',
    },
    {
        chave: 'conclusao_horas',
        titulo: 'Horas cumpridas: tarefas finais',
        quando: 'Quando o supervisor valida as horas que completam a carga horária.',
        para: 'Orientador, supervisor e estudante',
        conteudo: 'Relatório final, FAC, FAPO, agendamento da banca e FAA.',
    },
    {
        chave: 'prazo_banca',
        titulo: 'Prazo da banca (30 dias)',
        quando: '30 dias depois de cumprir as horas, se a banca não foi marcada e o estágio não foi encerrado.',
        para: 'Estudante e orientador',
        conteudo: 'Lembra o prazo de 60 dias para a apresentação à banca.',
    },
    {
        chave: 'lembrete_atividades',
        titulo: 'Lembrete de registro de atividades',
        quando: 'Quando o estudante passa mais de 5 dias sem registrar atividades (no máximo um a cada 7 dias).',
        para: 'Estudante (se não desligou o lembrete no perfil)',
        conteudo: 'Pede que registre as atividades e horas da semana.',
    },
    {
        chave: 'convite_banca',
        titulo: 'Convites da banca',
        quando: 'Quando o orientador agenda, remarca ou cancela a banca.',
        para: 'Orientador, avaliadores, estudante e supervisor convidado (quem não desligou os avisos de banca no perfil)',
        conteudo: 'Data, horário, local e convite para a agenda (.ics).',
    },
    {
        chave: 'supervisor_acesso',
        titulo: 'Acesso do supervisor externo',
        quando: 'Quando a conta do supervisor externo é aprovada, inclusive a criada com os dados que o estudante informou no cadastro do estágio.',
        para: 'Supervisor externo',
        conteudo: 'Como entrar (conta Google do e-mail cadastrado) e quais estagiários ele acompanha.',
    },
    {
        chave: 'relatorio',
        titulo: 'Relatório de estágio',
        quando: 'Quando o estudante envia o relatório e quando o orientador o aprova ou devolve.',
        para: 'Orientador (relatório para avaliar) e estudante (resultado da avaliação)',
        conteudo: 'Link para avaliar ou ajustar o relatório e o parecer do orientador.',
    },
];
const CHAVES = TIPOS_EMAIL.map((t) => t.chave);

// Um tipo sem linha na tabela conta como ligado (o padrão de antes desta tela),
// assim como um banco que ainda não recebeu a migração 035.
async function emailAtivo(chave, banco = pool) {
    try {
        const { rows } = await banco.query('SELECT ativo FROM configuracoes_emails WHERE chave = $1', [chave]);
        return rows.length ? rows[0].ativo !== false : true;
    } catch (erro) {
        if (erro.code === '42P01') return true; // tabela inexistente
        throw erro;
    }
}

async function listar(banco = pool) {
    const { rows } = await banco.query(`
        SELECT c.chave, c.ativo, c.atualizado_em, u.nome AS atualizado_por_nome
        FROM configuracoes_emails c LEFT JOIN usuarios u ON u.id = c.atualizado_por`);
    const porChave = Object.fromEntries(rows.map((r) => [r.chave, r]));
    return TIPOS_EMAIL.map((tipo) => ({ ...tipo, ativo: true, ...porChave[tipo.chave] }));
}

// Grava as escolhas; só registra autor e data em quem mudou de fato.
async function definir(ativos, usuarioId, banco = pool) {
    for (const chave of CHAVES) {
        const ativo = Boolean(ativos[chave]);
        await banco.query(`
            INSERT INTO configuracoes_emails (chave, ativo, atualizado_em, atualizado_por)
            VALUES ($1, $2, NOW(), $3)
            ON CONFLICT (chave) DO UPDATE SET ativo = EXCLUDED.ativo,
                atualizado_em = EXCLUDED.atualizado_em, atualizado_por = EXCLUDED.atualizado_por
            WHERE configuracoes_emails.ativo IS DISTINCT FROM EXCLUDED.ativo`, [chave, ativo, usuarioId]);
    }
}

module.exports = { TIPOS_EMAIL, CHAVES, emailAtivo, listar, definir };
