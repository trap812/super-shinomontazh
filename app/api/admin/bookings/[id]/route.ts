import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { bookings } from "../../../../../db/schema";
import { requireAdmin } from "../../../admin-auth";
import { json, safeSameOrigin } from "../../../booking-shared";
import { daySummary, fullDayMessage, isDayFullError } from "../../../day-capacity";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!safeSameOrigin(request)) return json({ error: "Откройте панель сотрудника на сайте." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Ожидаются данные JSON." }, 415);
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(id)) return json({ error: "Некорректный номер записи." }, 400);
  let status: "pending" | "confirmed" | "cancelled";
  try {
    const raw = await request.text();
    if (raw.length > 1024) return json({ error: "Слишком большой запрос." }, 413);
    const body = JSON.parse(raw) as { status?: unknown };
    if (!body || !["pending", "confirmed", "cancelled"].includes(String(body.status))) return json({ error: "Некорректный статус." }, 400);
    status = body.status as typeof status;
  } catch {
    return json({ error: "Не удалось прочитать данные." }, 400);
  }
  try {
    const rows = await getDb().update(bookings).set({ status }).where(eq(bookings.id, id))
      .returning({ id: bookings.id, status: bookings.status });
    if (!rows[0]) return json({ error: "Запись не найдена." }, 404);
    return json({ booking: rows[0] });
  } catch (error) {
    if (isDayFullError(error)) {
      try {
        const row = await getDb().select({ date: bookings.date }).from(bookings).where(eq(bookings.id, id)).limit(1);
        if (row[0]) {
          const summary = await daySummary(row[0].date);
          return json({ error: fullDayMessage(summary.capacity), code: "DAY_FULL", ...summary }, 409);
        }
      } catch { /* Preserve the capacity conflict even if its display summary fails. */ }
      return json({ error: "В этот день уже достигнут лимит заявок. Выберите другой день.", code: "DAY_FULL" }, 409);
    }
    return json({ error: "Не удалось изменить статус записи." }, 503);
  }
}
