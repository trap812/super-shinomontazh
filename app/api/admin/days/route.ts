import { getDb } from "../../../../db";
import { env } from "cloudflare:workers";
import { dailyLimits } from "../../../../db/schema";
import { requireAdmin } from "../../admin-auth";
import { json, safeSameOrigin, validCalendarDate } from "../../booking-shared";
import { daySummary } from "../../day-capacity";
import { isBranchId } from "../../../../lib/branches";

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const date = params.get("date") ?? "";
  const branchId = params.get("branchId") ?? "";
  if (!isBranchId(branchId)) return json({ error: "Выберите филиал из списка." }, 400);
  if (!validCalendarDate(date)) return json({ error: "Укажите корректную дату." }, 400);
  try { return json(await daySummary(branchId, date)); }
  catch { return json({ error: "Не удалось загрузить дневной лимит." }, 503); }
}

export async function PUT(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!safeSameOrigin(request, env.PUBLIC_SITE_ORIGIN)) return json({ error: "Откройте панель сотрудника на сайте." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Ожидаются данные JSON." }, 415);
  let date: string;
  let capacity: number;
  let branchId: string;
  try {
    const raw = await request.text();
    if (raw.length > 1024) return json({ error: "Слишком большой запрос." }, 413);
    const body = JSON.parse(raw) as { branchId?: unknown; date?: unknown; capacity?: unknown };
    if (!body || typeof body.date !== "string" || !validCalendarDate(body.date)) return json({ error: "Укажите корректную дату." }, 400);
    if (typeof body.branchId !== "string" || !isBranchId(body.branchId)) return json({ error: "Выберите филиал из списка." }, 400);
    if (typeof body.capacity !== "number" || !Number.isInteger(body.capacity) || body.capacity < 0 || body.capacity > 8) {
      return json({ error: "Дневной лимит должен быть целым числом от 0 до 8." }, 400);
    }
    date = body.date;
    branchId = body.branchId;
    capacity = body.capacity;
  } catch { return json({ error: "Не удалось прочитать данные." }, 400); }
  try {
    // A lower limit never removes or changes already accepted bookings.
    await getDb().insert(dailyLimits).values({ branchId, date, capacity })
      .onConflictDoUpdate({ target: [dailyLimits.branchId, dailyLimits.date], set: { capacity } });
    return json(await daySummary(branchId, date));
  } catch { return json({ error: "Не удалось сохранить дневной лимит." }, 503); }
}
