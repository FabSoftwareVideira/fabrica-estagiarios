-- Tour guiado pelo sistema: guarda a versão do tour que a pessoa já viu (ou
-- pulou). Aparece sozinho enquanto ela for menor que a versão atual
-- (TOUR_VERSAO em src/utils/tour.js); subir a versão mostra o tour de novo a todos.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS tour_versao INTEGER NOT NULL DEFAULT 0;
