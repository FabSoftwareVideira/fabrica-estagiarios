-- Motivo do desligamento, informado por quem registra (texto curto).
-- Desligamentos anteriores ficam sem motivo.
ALTER TABLE desligamentos ADD COLUMN IF NOT EXISTS motivo VARCHAR(200);
