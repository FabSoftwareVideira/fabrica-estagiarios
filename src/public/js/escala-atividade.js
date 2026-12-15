(() => {
    function escalaDoAluno(aluno) {
        const ficha = aluno.ficha_cadastro || {};
        return { inicio: ficha.inicio || '', fim: ficha.fim || '', principal: aluno.horario_trabalho || {}, secundario: ficha.horarioDiferenciado || null };
    }

    function turnosNaData(escala, data) {
        const formatoData = /^\d{4}-\d{2}-\d{2}$/;
        if (!formatoData.test(data) || (escala.inicio && data < escala.inicio) || (escala.fim && data > escala.fim)) return [];
        const calendario = new Date(data + 'T00:00:00Z');
        if (!Number.isFinite(calendario.getTime()) || calendario.toISOString().slice(0, 10) !== data) return [];
        const dia = calendario.getUTCDay();
        const secundario = escala.secundario;
        if (secundario && data >= secundario.inicio && data <= secundario.fim) {
            return secundario.turnos.filter(t => t.dia === dia).map(t => ({ inicio: t.entrada, fim: t.saida }));
        }
        const principal = (escala.principal || escala)[dia];
        return principal ? principal.turnos || [principal] : [];
    }

    function minutosHorario(hora) {
        if (hora === '24:00') return 1440;
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)) return NaN;
        return Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
    }

    const fimNoMesmoDia = fim => fim === '00:00' ? '24:00' : fim;
    const fimNoCampo = fim => fim === '24:00' ? '00:00' : fim;

    function cabeNoTurno(turnos, inicio, fim) {
        return inicio < fim && turnos.some(t => inicio >= t.inicio && fim <= t.fim);
    }

    function minutosPlanejados(turnos) {
        return turnos.reduce((total, t) => total + minutosHorario(t.fim) - minutosHorario(t.inicio), 0);
    }

    function duracaoEmHoras(minutos) {
        return String(Math.floor(minutos / 60)).padStart(2, '0') + ':' + String(minutos % 60).padStart(2, '0');
    }

    const api = { escalaDoAluno, turnosNaData, minutosHorario, fimNoMesmoDia, fimNoCampo, cabeNoTurno, minutosPlanejados, duracaoEmHoras };
    if (typeof module === 'object') module.exports = api;
    else window.escalaAtividade = api;
})();
