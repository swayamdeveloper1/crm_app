CREATE TABLE account_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  channel_type VARCHAR(20) NOT NULL,
  value VARCHAR(255) NOT NULL,
  value_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT account_channels_type CHECK (channel_type IN ('EMAIL', 'PHONE')),
  CONSTRAINT account_channels_sort CHECK (sort_order >= 0),
  UNIQUE (account_id, channel_type, value_key)
);

CREATE INDEX account_channels_account_id_idx ON account_channels (account_id);
CREATE INDEX account_channels_lookup_idx ON account_channels (channel_type, value_key);
