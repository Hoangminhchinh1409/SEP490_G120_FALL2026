-- Allow multi-vehicle heavy orders (e.g. 70 tons split across multiple containers) up to 500,000 kg
ALTER TABLE order_cargos DROP CONSTRAINT IF EXISTS order_cargos_actual_weight_kg_check;
ALTER TABLE order_cargos ADD CONSTRAINT order_cargos_actual_weight_kg_check CHECK (actual_weight_kg > 0 AND actual_weight_kg <= 500000);
