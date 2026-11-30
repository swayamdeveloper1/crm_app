ALTER TABLE product_interests
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS product_interests_product_id_idx
  ON product_interests (product_id);
