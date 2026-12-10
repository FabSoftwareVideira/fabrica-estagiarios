// Instruções do SIPAC que o orientador vê ao publicar a ata da banca. O setor
// de estágios edita na tela "Ata no SIPAC" (src/controllers/professor/sipac.js).
const { pool } = require('../config/database');

// Onde o orientador cadastra a ata (fixo; o resto o setor de estágios edita).
const ENDERECO = 'https://sig.ifc.edu.br/sipac/';
const CAMINHO = ['Protocolo', 'Menu', 'Documentos', 'Cadastrar Documento'];
// os mesmos padrões da migração 046, para quando a linha não existir
const PADRAO = {
    tipo_documento: 'ATA',
    unidade_destino: '11.01.07.01.03.03 VIDEIRA - COORD.EXTENSÃO, ESTAG EGRESSOS (11.01.07.01.03.03)',
    orientacoes: '',
};

// "Assunto Detalhado" do documento, já com os dados do estudante.
function assuntoDetalhado(aluno) {
    const matricula = aluno.matricula ? `, matrícula ${aluno.matricula}` : '';
    const curso = aluno.curso ? `, ${aluno.curso}` : '';
    return `Ata da banca de estágio supervisionado do(a) estudante ${aluno.nome}${matricula}${curso}.`;
}

async function buscar() {
    const { rows } = await pool.query('SELECT tipo_documento, unidade_destino, orientacoes, atualizado_em FROM configuracao_sipac WHERE id = 1');
    return rows[0] || { ...PADRAO };
}

async function salvar({ tipoDocumento, unidadeDestino, orientacoes }, porId) {
    await pool.query(
        `INSERT INTO configuracao_sipac (id, tipo_documento, unidade_destino, orientacoes, atualizado_em, atualizado_por)
         VALUES (1, $1, $2, $3, NOW(), $4)
         ON CONFLICT (id) DO UPDATE SET tipo_documento = EXCLUDED.tipo_documento, unidade_destino = EXCLUDED.unidade_destino,
             orientacoes = EXCLUDED.orientacoes, atualizado_em = NOW(), atualizado_por = EXCLUDED.atualizado_por`,
        [tipoDocumento, unidadeDestino, orientacoes, porId]);
}

module.exports = { ENDERECO, CAMINHO, assuntoDetalhado, buscar, salvar };
