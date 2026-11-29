import { and, eq, ne } from "drizzle-orm";
import { getDb } from "../../../db";
import { bookings } from "../../../db/schema";
import { dateRange, futureSlot, json, TIMEZONE, validDate } from "../booking-shared";

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  const range = dateRange();
  if (!validDate(date)) return json({ error: "Выберите дату в ближайшие 30 дней.", minDate: range.minDate, maxDate: range.maxDate }, 400);
  try {
    const reserved = await getDb().select({ time: bookings.time }).from(bookings)
      .where(and(eq(bookings.date, date), ne(bookings.status, "cancelled")));
    const taken = new Set(reserved.map((row) => row.time));
    const slots = Array.from({ length: 24 }, (_, hour) => {
      const time = `${String(hour).padStart(2, "0")}:00`;
      return { time, available: futureSlot(date, time) && !taken.has(time) };
    });
    return json({ date, timezone: TIMEZONE, minDate: range.minDate, maxDate: range.maxDate, slots });
  } catch {
    return json({ error: "Расписание временно недоступно. Попробуйте позже или позвоните нам." }, 503);
  }
}
