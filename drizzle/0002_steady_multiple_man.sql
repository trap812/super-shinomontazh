DROP TRIGGER IF EXISTS bookings_daily_capacity_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS bookings_daily_capacity_update;
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_daily_limits` (
	`branch_id` text DEFAULT 'leninsky' NOT NULL,
	`date` text NOT NULL,
	`capacity` integer NOT NULL,
	PRIMARY KEY(`branch_id`, `date`),
	CONSTRAINT "daily_limits_branch_valid" CHECK("__new_daily_limits"."branch_id" IN ('leninsky', 'veteranov', 'avtovo')),
	CONSTRAINT "daily_limits_capacity_valid" CHECK(typeof("__new_daily_limits"."capacity") = 'integer' AND "__new_daily_limits"."capacity" BETWEEN 0 AND 8)
);
--> statement-breakpoint
INSERT INTO `__new_daily_limits`("branch_id", "date", "capacity") SELECT 'leninsky', "date", "capacity" FROM `daily_limits`;--> statement-breakpoint
DROP TABLE `daily_limits`;--> statement-breakpoint
ALTER TABLE `__new_daily_limits` RENAME TO `daily_limits`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `bookings` ADD `branch_id` text DEFAULT 'leninsky' NOT NULL;--> statement-breakpoint
CREATE INDEX `bookings_branch_date_index` ON `bookings` (`branch_id`,`date`);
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
