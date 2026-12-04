// Muitos testes definem o estágio informando a empresa pelo nome, como antes
// das concedentes cadastradas. Para as telas que definem o estágio (inclusão,
// aprovação e edição), este auxiliar troca o nome pela concedente cadastrada
// com esse nome (criando-a, com um CNPJ válido, se preciso) e completa os campos
// novos obrigatórios com valores válidos. O que o teste já mandou é mantido,
// para os testes de validação continuarem testando o que pretendem.
const ROTAS_DE_ESTAGIO = /^\/professor\/(estagios|estagios\/rascunho|cadastro-aluno\/\d+|aluno\/\d+)$/;

// Dígitos verificadores, para gerar documentos válidos nos testes.
function gerarCnpj(numero) {
    const base = String(11222333 + numero).padStart(8, '0') + '0001';
    const digito = (d, pesos) => { const r = pesos.reduce((t, p, i) => t + Number(d[i]) * p, 0) % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = digito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return base + d1 + digito(base + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
}
function gerarCpf(numero) {
    const base = String(123456000 + numero).padStart(9, '0');
    const digito = (d) => { let soma = 0; for (let i = 0; i < d.length; i += 1) soma += Number(d[i]) * (d.length + 1 - i); const r = (soma * 10) % 11; return r === 10 ? 0 : r; };
    const d1 = digito(base);
    return base + d1 + digito(base + d1);
}

const ATIVIDADES_PADRAO = 'Preparar relatórios de campo e apoiar a equipe técnica no controle de qualidade.';

// consultar(sql, params) deve devolver as linhas (array).
async function concedentePorNome(consultar, nome) {
    const [existente] = await consultar('SELECT id FROM concedentes WHERE nome = $1', [nome]);
    if (existente) return existente.id;
    const [{ total }] = await consultar('SELECT COUNT(*)::int AS total FROM concedentes', []);
    const [criada] = await consultar('INSERT INTO concedentes (nome, documento) VALUES ($1, $2) RETURNING id', [nome, gerarCnpj(total + 1)]);
    return criada.id;
}

async function adaptarCorpo(consultar, rota, corpo) {
    if (!corpo || !ROTAS_DE_ESTAGIO.test(rota.split('?')[0])) return corpo;
    // só formulários que definem o estágio (têm carga horária ou empresa)
    if (!('carga_horaria' in corpo) && !('empresa' in corpo)) return corpo;
    const novo = { ...corpo };
    if ('empresa' in novo) {
        const nome = String(novo.empresa || '').trim();
        if (nome && nome.length <= 200 && !('concedente_id' in novo)) novo.concedente_id = String(await concedentePorNome(consultar, nome));
        delete novo.empresa;
    }
    if (!('ano_curso' in novo)) novo.ano_curso = '2';
    if (!('tipo_estagio' in novo)) novo.tipo_estagio = 'nao_obrigatorio';
    if (!('atividades_previstas' in novo)) novo.atividades_previstas = ATIVIDADES_PADRAO;
    if (novo.supervisor_id && !('supervisor_cpf' in novo)) novo.supervisor_cpf = gerarCpf(Number(novo.supervisor_id));
    return novo;
}

module.exports = { adaptarCorpo, concedentePorNome, gerarCnpj, gerarCpf, ATIVIDADES_PADRAO };
