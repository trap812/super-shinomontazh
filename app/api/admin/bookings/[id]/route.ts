import { and, eq } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { getDb } from "../../../../../db";
import { bookings } from "../../../../../db/schema";
import { requireAdmin } from "../../../admin-auth";
import { json, normalizePhone, safeSameOrigin, SERVICE_IDS, validDate } from "../../../booking-shared";
import { daySummary, fullDayMessage, isDayFullError } from "../../../day-capacity";
import { isBranchId } from "../../../../../lib/branches";

const allowedFields = new Set(["branchId", "customerName", "phone", "email", "carBrand", "service", "date", "comment", "status"]);
type BookingChanges = Partial<Pick<typeof bookings.$inferInsert,
  "branchId" | "customerName" | "phone" | "email" | "carBrand" | "service" | "date" | "comment" | "status">>;

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (!safeSameOrigin(request, env.PUBLIC_SITE_ORIGIN)) return json({ error: "Откройте панель сотрудника на сайте." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Ожидаются данные JSON." }, 415);
  const { id } = await context.params;
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(id)) return json({ error: "Некорректный номер записи." }, 400);
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: "Слишком большой запрос." }, 413);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "Проверьте данные записи." }, 400);
    body = parsed as Record<string, unknown>;
    const fields = Object.keys(body);
    if (!fields.length) return json({ error: "Укажите хотя бы одно поле для изменения." }, 400);
    if (fields.some((field) => !allowedFields.has(field))) return json({ error: "Переданы неподдерживаемые поля. Время отдельно не редактируется: запись ведётся по дням." }, 400);
  } catch { return json({ error: "Не удалось прочитать данные." }, 400); }

  let targetDate: string | null = null;
  let targetBranchId: string | null = null;
  try {
    const db = getDb();
    const current = await db.select({ branchId: bookings.branchId, date: bookings.date }).from(bookings).where(eq(bookings.id, id)).limit(1);
    if (!current[0]) return json({ error: "Запись не найдена." }, 404);
    targetDate = current[0].date;
    targetBranchId = current[0].branchId;
    const changes: BookingChanges = {};
    const supplied = (field: string) => Object.hasOwn(body, field);
    const text = (field: string) => typeof body[field] === "string" ? (body[field] as string).trim() : null;

    if (supplied("branchId")) {
      const value = text("branchId");
      if (value === null || !isBranchId(value)) return json({ error: "Выберите филиал из списка." }, 400);
      changes.branchId = value;
      targetBranchId = value;
    }

    if (supplied("customerName")) {
      const value = text("customerName");
      if (value === null || value.length < 2 || value.length > 100) return json({ error: "Укажите имя от 2 до 100 символов." }, 400);
      changes.customerName = value;
    }
    if (supplied("carBrand")) {
      const value = text("carBrand");
      if (value === null || value.length < 2 || value.length > 80) return json({ error: "Укажите марку автомобиля от 2 до 80 символов." }, 400);
      changes.carBrand = value;
    }
    if (supplied("phone")) {
      const value = normalizePhone(body.phone);
      if (!value) return json({ error: "Проверьте номер телефона." }, 400);
      changes.phone = value;
    }
    if (supplied("email")) {
      const value = text("email");
      if (!value || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return json({ error: "Укажите корректную электронную почту." }, 400);
      changes.email = value;
    }
    if (supplied("service")) {
      const value = text("service");
      if (value === null || !(SERVICE_IDS as readonly string[]).includes(value)) return json({ error: "Выберите услугу из списка." }, 400);
      changes.service = value;
    }
    if (supplied("date")) {
      const value = text("date");
      if (value === null || (value !== current[0].date && !validDate(value))) return json({ error: "Для переноса выберите день в ближайшие 30 дней." }, 400);
      changes.date = value;
      targetDate = value;
    }
    if (supplied("comment")) {
      const value = body.comment === null ? "" : text("comment");
      if (value === null || value.length > 1000) return json({ error: "Комментарий должен быть не длиннее 1000 символов." }, 400);
      changes.comment = value || null;
    }
    if (supplied("status")) {
      const value = text("status");
      if (value === null || !["pending", "confirmed", "cancelled"].includes(value)) return json({ error: "Некорректный статус." }, 400);
      changes.status = value as "pending" | "confirmed" | "cancelled";
    }

    // One UPDATE is all-or-nothing, including capacity triggers. Never alter the
    // original id, createdAt, time, idempotency key or request hash.
    const rows = await db.update(bookings).set(changes)
      .where(and(eq(bookings.id, id), eq(bookings.branchId, current[0].branchId), eq(bookings.date, current[0].date)))
      .returning({
        id: bookings.id, branchId: bookings.branchId, customerName: bookings.customerName, carBrand: bookings.carBrand,
        phone: bookings.phone, email: bookings.email, service: bookings.service,
        date: bookings.date, comment: bookings.comment, status: bookings.status, createdAt: bookings.createdAt,
      });
    if (!rows[0]) return json({ error: "Запись изменилась, пока вы её редактировали. Обновите список и повторите попытку.", code: "BOOKING_CHANGED" }, 409);
    return json({ booking: rows[0] });
  } catch (error) {
    if (isDayFullError(error)) {
      try {
        if (targetDate && targetBranchId) {
          const summary = await daySummary(targetBranchId, targetDate);
          return json({ error: fullDayMessage(summary.capacity), code: "DAY_FULL", ...summary }, 409);
        }
      } catch { /* Preserve the capacity conflict even if its display summary fails. */ }
      return json({ error: "В этот день уже достигнут лимит заявок. Выберите другой день.", code: "DAY_FULL" }, 409);
    }
    return json({ error: "Не удалось изменить запись." }, 503);
  }
}
