// Exportação: cada tabela da tela vira uma planilha.
const { RESULTADOS } = require('../../utils/ata');
const { ETAPAS_FUNIL } = require('./fluxo');

const num = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
const TABELAS = {
    'hoje-cadastros': { aba: 'hoje', titulo: 'Cadastros aguardando aprovação', montar: (d) => [['Estudante', 'Curso', 'Cadastro'], ...d.cadastros.map((a) => [a.nome, a.cursoCurto, a.criado_em])] },
    'hoje-bancas': { aba: 'hoje', titulo: 'Bancas da semana', montar: (d) => [['Estudante', 'Data', 'Hora', 'Sala', 'Orientador'], ...d.bancas.map((b) => [b.nome, b.data, b.hora, b.sala, b.orientador_nome])] },
    funil: { aba: 'fluxo', titulo: 'Funil do estágio', montar: (d) => [['Curso', ...ETAPAS_FUNIL.map((e) => e[1])], ...d.cursos.map((c) => [c.nome, ...c.etapas.map((e) => e.n)]), ['Total', ...d.funilGeral.map((e) => e.n)]] },
    tempos: { aba: 'fluxo', titulo: 'Tempo médio em cada etapa (dias)', montar: (d) => [['Curso', 'Estudantes', ...d.tempos[0].etapas.map((e) => e.rotulo)], ...d.tempos.map((t) => [t.nome, t.estudantes, ...t.etapas.map((e) => num(e.dias))])] },
    'prazo-banca': { aba: 'fluxo', titulo: 'Prazo da banca', montar: (d) => [['Estudante', 'Curso', 'Dias desde o término', 'Situação'], ...d.faixas.flatMap((f) => f.estudantes.map((a) => [a.nome, a.cursoCurto, a.prazo.dias, f.rotulo]))] },
    projecao: { aba: 'ritmo', titulo: 'Projeção de término', montar: (d) => [['Estudante', 'Curso', 'Horas registradas', 'Carga', 'Ritmo (h/semana)', 'Previsão de término', 'Alerta'], ...d.projecao.map((a) => [a.nome, a.cursoCurto, num(a.registradas), a.carga_horaria, num(a.ritmo), a.previsao || '', a.alerta === 'sem_ritmo' ? 'Sem registros recentes' : (a.alerta === 'atrasa' ? 'Termina depois do período letivo' : '')])] },
    'sem-registro': { aba: 'ritmo', titulo: 'Estudantes sem registrar', montar: (d) => [['Estudante', 'Curso', 'Dias sem registro', 'Última atividade', 'Último lembrete'], ...d.semRegistro.map((a) => [a.nome, a.cursoCurto, a.dias_sem_registro, a.ultima_atividade || '', a.ultimo_lembrete || ''])] },
    'fila-validacao': { aba: 'supervisao', titulo: 'Fila de validação por supervisor', montar: (d) => [['Supervisor', 'Estudantes', 'Atividades pendentes', 'Horas pendentes', 'Dias da mais antiga'], ...d.fila.map((s) => [s.nome, s.estudantes, s.atividades, num(s.horas), s.dias_mais_antiga])] },
    'resposta-supervisor': { aba: 'supervisao', titulo: 'Tempo de resposta por supervisor', montar: (d) => [['Supervisor', 'Atividades avaliadas', 'Dias em média', 'Maior espera (dias)'], ...d.porSupervisor.map((s) => [s.nome, s.avaliadas, num(s.dias_medios), num(s.dias_maximo)])] },
    'resposta-empresa': { aba: 'supervisao', titulo: 'Tempo de resposta por empresa', montar: (d) => [['Empresa', 'Atividades avaliadas', 'Dias em média', 'Maior espera (dias)'], ...d.porEmpresa.map((s) => [s.nome, s.avaliadas, num(s.dias_medios), num(s.dias_maximo)])] },
    carga: { aba: 'supervisao', titulo: 'Carga por orientador e supervisor', montar: (d) => [['Nome', 'Orientandos', 'Supervisionados', 'Em andamento', 'Aguardando banca'], ...d.responsaveis.map((r) => [r.nome, r.orientandos, r.supervisionados, r.andamento, r.aguardandoBanca])] },
    empresas: { aba: 'empresas', titulo: 'Empresas concedentes', montar: (d) => [['Empresa', 'Estagiários', 'Por curso', 'Média da FAC', 'Desligamentos', 'Taxa de desligamento (%)'], ...d.ranking.map((e) => [e.nome, e.estagiarios, Object.entries(e.porCurso).map(([c, n]) => `${c}: ${n}`).join('; '), num(e.mediaFac), e.desligamentos, e.taxaDesligamento])] },
    desligamentos: { aba: 'empresas', titulo: 'Desligamentos', montar: (d) => [['Estudante', 'Curso', 'Empresa', 'Data', 'Horas cumpridas (%)', 'Motivo'], ...d.desligamentos.map((x) => [x.nome, x.cursoCurto, x.empresa, x.desligado_em, x.percentualHoras, x.motivo || ''])] },
    notas: { aba: 'resultados', titulo: 'Notas por curso', montar: (d) => [['Curso', 'Encerrados', 'Média final', 'FAC', 'FAPO', 'Banca', 'FAA', ...Object.values(RESULTADOS)], ...d.porCurso.map((c) => [c.nome, c.encerrados, num(c.medias.final), num(c.medias.fac), num(c.medias.fapo), num(c.medias.banca), num(c.medias.faa), ...c.resultados.map((r) => r.n)])] },
    faa: { aba: 'resultados', titulo: 'Autoavaliação (FAA)', montar: (d) => [['Curso', 'Pergunta', 'Sim', 'Mais ou menos', 'Não'], ...d.faa.flatMap((c) => c.perguntas.map((p) => [c.nome, p.pergunta, p.sim, p.mais, p.nao]))] },
    concluintes: { aba: 'resultados', titulo: 'Concluintes por semestre', montar: (d) => [['Semestre', ...(d.concluintes[0] ? d.concluintes[0].porCurso.map((c) => c.nome) : []), 'Total'], ...d.concluintes.map((s) => [s.semestre, ...s.porCurso.map((c) => c.n), s.total])] },
};

module.exports = {
    TABELAS,
};
