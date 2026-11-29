-- Append these schema-only triggers to the NEW, not-yet-applied migration.
-- Drizzle's generated migration must first drop bookings_active_slot_unique,
-- add bookings.car_brand, and create daily_limits.
CREATE TRIGGER bookings_daily_capacity_insert
BEFORE INSERT ON bookings
WHEN NEW.status <> 'cancelled'
 AND NOT EXISTS (SELECT 1 FROM bookings WHERE idempotency_key = NEW.idempotency_key)
 AND (SELECT COUNT(*) FROM bookings WHERE date = NEW.date AND status <> 'cancelled')
     >= COALESCE((SELECT capacity FROM daily_limits WHERE date = NEW.date), 8)
BEGIN
  SELECT RAISE(ABORT, 'DAY_FULL');
END;
--> statement-breakpoint
CREATE TRIGGER bookings_daily_capacity_update
BEFORE UPDATE OF date, status ON bookings
WHEN NEW.status <> 'cancelled'
 AND (OLD.status = 'cancelled' OR NEW.date <> OLD.date)
 AND (SELECT COUNT(*) FROM bookings WHERE date = NEW.date AND status <> 'cancelled' AND id <> OLD.id)
     >= COALESCE((SELECT capacity FROM daily_limits WHERE date = NEW.date), 8)
BEGIN
  SELECT RAISE(ABORT, 'DAY_FULL');
END;
