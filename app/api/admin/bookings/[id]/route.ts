import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { bookings } from "../../../../../db/schema";
import { requireAdmin } from "../../../admin-auth";
import { json, safeSameOrigin } from "../../../booking-shared";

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
    // Reopening a cancelled request may collide with a newly reserved slot.
    if (String(error).includes("UNIQUE constraint failed") || String(error).includes("bookings_active_slot_unique")) {
      return json({ error: "Это время уже занято другой записью.", code: "SLOT_TAKEN" }, 409);
    }
    return json({ error: "Не удалось изменить статус записи." }, 503);
  }
}
