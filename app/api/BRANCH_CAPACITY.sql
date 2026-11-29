-- NEW migration only. Put the two DROP statements BEFORE rebuilding daily_limits.
-- Put CREATE statements AFTER booking branch_id and the composite daily_limits
-- (branch_id,date) primary key exist. Old migrations are immutable.
DROP TRIGGER IF EXISTS bookings_daily_capacity_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS bookings_daily_capacity_update;
--> statement-breakpoint
CREATE TRIGGER bookings_daily_capacity_insert
BEFORE INSERT ON bookings
WHEN NEW.status <> 'cancelled'
 AND NOT EXISTS (SELECT 1 FROM bookings WHERE idempotency_key = NEW.idempotency_key)
 AND (SELECT COUNT(*) FROM bookings
      WHERE branch_id = NEW.branch_id AND date = NEW.date AND status <> 'cancelled')
     >= COALESCE((SELECT capacity FROM daily_limits
                  WHERE branch_id = NEW.branch_id AND date = NEW.date), 8)
BEGIN
  SELECT RAISE(ABORT, 'DAY_FULL');
END;
--> statement-breakpoint
CREATE TRIGGER bookings_daily_capacity_update
BEFORE UPDATE OF branch_id, date, status ON bookings
WHEN NEW.status <> 'cancelled'
 AND (OLD.status = 'cancelled' OR NEW.date <> OLD.date OR NEW.branch_id <> OLD.branch_id)
 AND (SELECT COUNT(*) FROM bookings
      WHERE branch_id = NEW.branch_id AND date = NEW.date AND status <> 'cancelled' AND id <> OLD.id)
     >= COALESCE((SELECT capacity FROM daily_limits
                  WHERE branch_id = NEW.branch_id AND date = NEW.date), 8)
BEGIN
  SELECT RAISE(ABORT, 'DAY_FULL');
END;
