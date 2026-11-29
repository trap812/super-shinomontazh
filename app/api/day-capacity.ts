import { and, count, eq, ne } from "drizzle-orm";
import { getDb } from "../../db";
import { bookings, dailyLimits } from "../../db/schema";
import { dateRange, TIMEZONE } from "./booking-shared";

export function fullDayMessage(capacity: number) {
  return capacity === 0
    ? "Онлайн-запись на этот день закрыта. Выберите другую дату или позвоните нам."
    : "Вероятно, это загруженный день. Все места онлайн-записи заняты. Выберите другую дату или позвоните нам.";
}

export async function daySummary(branchId: string, date: string) {
  const db = getDb();
  const [limits, counts] = await Promise.all([
    db.select({ capacity: dailyLimits.capacity }).from(dailyLimits).where(and(eq(dailyLimits.branchId, branchId), eq(dailyLimits.date, date))).limit(1),
    db.select({ total: count() }).from(bookings).where(and(eq(bookings.branchId, branchId), eq(bookings.date, date), ne(bookings.status, "cancelled"))),
  ]);
  const capacity = Math.min(8, Math.max(0, limits[0]?.capacity ?? 8));
  const booked = counts[0]?.total ?? 0;
  const remaining = Math.max(0, capacity - booked);
  const range = dateRange();
  return {
    branchId, date, capacity, booked, remaining, available: remaining > 0, busy: remaining === 0,
    message: remaining > 0 ? `Можно оставить заявку на этот день. Осталось мест: ${remaining}. Сотрудник вскоре перезвонит.` : fullDayMessage(capacity),
    minDate: range.minDate, maxDate: range.maxDate, timezone: TIMEZONE,
  };
}

export function isDayFullError(error: unknown) {
  let current: unknown = error;
  for (let depth = 0; current && depth < 8; depth++) {
    if (String(current).includes("DAY_FULL")) return true;
    current = typeof current === "object" ? (current as { cause?: unknown }).cause : null;
  }
  return false;
}
