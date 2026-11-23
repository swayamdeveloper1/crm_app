ALTER TABLE notifications
  ADD COLUMN due_at TIMESTAMPTZ,
  ADD COLUMN snooze_until TIMESTAMPTZ,
  ADD COLUMN reminder_status VARCHAR(20),
  ADD COLUMN stop_reason VARCHAR(40),
  ADD COLUMN acknowledged_at TIMESTAMPTZ;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_reminder_status CHECK (
    reminder_status IS NULL OR reminder_status IN ('PENDING', 'SNOOZED', 'STOPPED')
  );

ALTER TABLE notifications
  ADD CONSTRAINT notifications_snooze CHECK (
    snooze_until IS NULL OR reminder_status = 'SNOOZED'
  );

CREATE INDEX notifications_pending_reminders_idx
  ON notifications (due_at)
  WHERE reminder_status IN ('PENDING', 'SNOOZED');
