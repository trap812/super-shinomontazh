import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const bookings = sqliteTable("bookings", {
  id: text("id").primaryKey(),
  branchId: text("branch_id").notNull().default("leninsky"),
  customerName: text("customer_name").notNull(),
  carBrand: text("car_brand").notNull().default(""),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  service: text("service").notNull(),
  date: text("date").notNull(),
  time: text("time").notNull(),
  comment: text("comment"),
  status: text("status", { enum: ["pending", "confirmed", "cancelled"] }).notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestHash: text("request_hash").notNull(),
}, (table) => [
  uniqueIndex("bookings_idempotency_key_unique").on(table.idempotencyKey),
  index("bookings_date_index").on(table.date),
  index("bookings_branch_date_index").on(table.branchId, table.date),
  check("bookings_status_valid", sql`${table.status} in ('pending', 'confirmed', 'cancelled')`),
]);

export const dailyLimits = sqliteTable("daily_limits", {
  branchId: text("branch_id").notNull().default("leninsky"),
  date: text("date").notNull(),
  capacity: integer("capacity").notNull(),
}, (table) => [
  primaryKey({ columns: [table.branchId, table.date] }),
  check("daily_limits_branch_valid", sql`${table.branchId} IN ('leninsky', 'veteranov', 'avtovo')`),
  check("daily_limits_capacity_valid", sql`typeof(${table.capacity}) = 'integer' AND ${table.capacity} BETWEEN 0 AND 8`),
]);

export const emailOutbox = sqliteTable("email_outbox", {
  id: text("id").primaryKey(),
  bookingId: text("booking_id").notNull().references(() => bookings.id),
  kind: text("kind", { enum: ["customer", "business"] }).notNull(),
  status: text("status", { enum: ["pending", "sending", "sent", "failed", "not_configured"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  providerId: text("provider_id"),
}, (table) => [
  uniqueIndex("email_outbox_booking_kind_unique").on(table.bookingId, table.kind),
]);
