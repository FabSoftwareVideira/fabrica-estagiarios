-- Prazo da banca: depois de cumprir as horas, o estudante deve apresentar à
-- banca em até 60 dias. Guarda quando as horas foram cumpridas e se o aviso
-- dos 30 dias sem banca já saiu para o estágio atual.
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS horas_cumpridas_em TIMESTAMPTZ;
ALTER TABLE alunos ADD COLUMN IF NOT EXISTS aviso_prazo_banca_versao INTEGER;

-- O status vira "concluido" em vários pontos (validação, edição da carga,
-- reversão de desligamento); o gatilho registra a data em todos eles.
CREATE OR REPLACE FUNCTION registrar_horas_cumpridas() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'concluido' THEN
        IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'concluido' OR NEW.horas_cumpridas_em IS NULL THEN
            NEW.horas_cumpridas_em := COALESCE(NEW.horas_cumpridas_em, NOW());
        END IF;
    ELSE
        NEW.horas_cumpridas_em := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS alunos_registram_horas_cumpridas ON alunos;
CREATE TRIGGER alunos_registram_horas_cumpridas BEFORE INSERT OR UPDATE OF status, horas_cumpridas_em ON alunos
    FOR EACH ROW EXECUTE FUNCTION registrar_horas_cumpridas();

-- Estágios que já tinham cumprido as horas: usa a última validação que conta
-- para a carga (ou a data da última atividade validada).
UPDATE alunos a SET horas_cumpridas_em = COALESCE(
        (SELECT MAX(at.avaliado_em) FROM atividades at
         WHERE at.aluno_id = a.usuario_id AND at.status_validacao = 'validada' AND at.contabilizar),
        (SELECT MAX(at.data)::timestamptz FROM atividades at
         WHERE at.aluno_id = a.usuario_id AND at.status_validacao = 'validada' AND at.contabilizar),
        NOW())
WHERE a.status = 'concluido' AND a.horas_cumpridas_em IS NULL;

-- Quem já passou dos 30 dias antes deste recurso não recebe o aviso retroativo.
UPDATE alunos SET aviso_prazo_banca_versao = versao_estagio
WHERE status = 'concluido' AND horas_cumpridas_em <= NOW() - INTERVAL '30 days';
