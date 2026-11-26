-- Label correction for an organization whose book was stamped with the UAE default.
-- Numeric amounts are not converted and are not modified.
-- A book that already stores any currency other than AED is left unchanged.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organization_profile WHERE currency_code = 'AED') THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM enquiries WHERE currency_code IS NOT NULL AND currency_code <> 'AED'
    UNION ALL
    SELECT 1 FROM opportunities WHERE currency_code IS NOT NULL AND currency_code <> 'AED'
    UNION ALL
    SELECT 1 FROM quotations WHERE currency_code <> 'AED'
  ) THEN
    RAISE NOTICE 'INR label correction skipped because a currency other than AED is already stored.';
    RETURN;
  END IF;

  UPDATE enquiries SET currency_code = 'INR' WHERE currency_code = 'AED';
  UPDATE opportunities SET currency_code = 'INR' WHERE currency_code = 'AED';
  UPDATE quotations SET currency_code = 'INR' WHERE currency_code = 'AED';
  UPDATE organization_profile
  SET currency_code = 'INR', updated_at = CURRENT_TIMESTAMP
  WHERE currency_code = 'AED';
END $$;
