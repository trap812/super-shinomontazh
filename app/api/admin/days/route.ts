import { getDb } from "../../../../db";
import { dailyLimits } from "../../../../db/schema";
import { requireAdmin } from "../../admin-auth";
import { json, safeSameOrigin, validCalendarDate } from "../../booking-shared";
import { daySummary } from "../../day-capacity";

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!validCalendarDate(date)) return json({ error: "Укажите корректную дату." }, 400);
  try { return json(await daySummary(date)); }
  catch { return json({ error: "Не удалось загрузить дневной лимит." }, 503); }
}

export async function PUT(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!safeSameOrigin(request)) return json({ error: "Откройте панель сотрудника на сайте." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Ожидаются данные JSON." }, 415);
  let date: string;
  let capacity: number;
  try {
    const raw = await request.text();
    if (raw.length > 1024) return json({ error: "Слишком большой запрос." }, 413);
    const body = JSON.parse(raw) as { date?: unknown; capacity?: unknown };
    if (!body || typeof body.date !== "string" || !validCalendarDate(body.date)) return json({ error: "Укажите корректную дату." }, 400);
    if (typeof body.capacity !== "number" || !Number.isInteger(body.capacity) || body.capacity < 0 || body.capacity > 8) {
      return json({ error: "Дневной лимит должен быть целым числом от 0 до 8." }, 400);
    }
    date = body.date;
    capacity = body.capacity;
  } catch { return json({ error: "Не удалось прочитать данные." }, 400); }
  try {
    // A lower limit never removes or changes already accepted bookings.
    await getDb().insert(dailyLimits).values({ date, capacity }).onConflictDoUpdate({ target: dailyLimits.date, set: { capacity } });
    return json(await daySummary(date));
  } catch { return json({ error: "Не удалось сохранить дневной лимит." }, 503); }
}
