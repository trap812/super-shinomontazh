import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { bookings } from "../../../../db/schema";
import { requireAdmin } from "../../admin-auth";
import { json, validCalendarDate } from "../../booking-shared";

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const date = params.get("date");
  const status = params.get("status");
  if (date && !validCalendarDate(date)) return json({ error: "Некорректная дата." }, 400);
  if (status && !["pending", "confirmed", "cancelled"].includes(status)) return json({ error: "Некорректный статус." }, 400);
  try {
    const rows = await getDb().select({
      id: bookings.id, customerName: bookings.customerName, carBrand: bookings.carBrand, phone: bookings.phone, email: bookings.email,
      service: bookings.service, date: bookings.date, time: bookings.time, comment: bookings.comment,
      status: bookings.status, createdAt: bookings.createdAt,
    }).from(bookings).where(and(
      date ? eq(bookings.date, date) : undefined,
      status ? eq(bookings.status, status as "pending" | "confirmed" | "cancelled") : undefined,
    )).orderBy(desc(bookings.date), asc(bookings.createdAt)).limit(200);
    return json({ bookings: rows, limit: 200 });
  } catch {
    return json({ error: "Не удалось загрузить записи." }, 503);
  }
}
