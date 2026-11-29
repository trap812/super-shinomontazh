import { eq } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { getDb } from "../../../db";
import { bookings } from "../../../db/schema";
import { notifyBooking, readBookingEmailStatus } from "../booking-email";
import { bookingHash, json, parseBooking, safeSameOrigin } from "../booking-shared";
import { daySummary, fullDayMessage, isDayFullError } from "../day-capacity";

const successMessage = "Заявка на выбранный день получена. Сотрудник вскоре перезвонит, чтобы согласовать приезд.";

export async function POST(request: Request) {
  if (!safeSameOrigin(request, env.PUBLIC_SITE_ORIGIN)) return json({ error: "Отправьте заявку через форму на сайте." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return json({ error: "Ожидаются данные JSON." }, 415);
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: "Слишком большой запрос." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Не удалось прочитать данные записи." }, 400);
  }
  const input = parseBooking(body, request.headers.get("idempotency-key"));
  if (typeof input === "string") return json({ error: input }, 400);
  const requestHash = await bookingHash(input);
  const replayResponse = async () => {
    const previous = await getDb().select({ id: bookings.id, status: bookings.status, requestHash: bookings.requestHash })
      .from(bookings).where(eq(bookings.idempotencyKey, input.idempotencyKey)).limit(1);
    if (!previous[0]) return null;
    if (previous[0].requestHash !== requestHash) return json({ error: "Эта попытка записи уже использована. Обновите форму." }, 409);
    if (previous[0].status === "cancelled") return json({ error: "Эта запись отменена. Создайте новую заявку.", code: "BOOKING_CANCELLED" }, 409);
    const emailStatus = await readBookingEmailStatus(previous[0].id);
    return json({ id: previous[0].id, status: previous[0].status, message: successMessage, repeated: true, emailStatus });
  };
  try {
    const db = getDb();
    const repeated = await replayResponse();
    if (repeated) return repeated;
    // SQLite triggers enforce capacity atomically; this is not a count-then-insert check.
    const inserted = await db.insert(bookings).values({
      ...input, time: "", id: crypto.randomUUID(), createdAt: new Date().toISOString(), status: "pending", requestHash,
    }).onConflictDoNothing().returning({ id: bookings.id, status: bookings.status });
    if (inserted[0]) {
      const emailStatus = await notifyBooking(inserted[0].id, input);
      return json({ ...inserted[0], message: successMessage, emailStatus }, 201);
    }
    const racedReplay = await replayResponse();
    if (racedReplay) return racedReplay;
    return json({ error: "Не удалось сохранить заявку. Обновите форму и повторите попытку." }, 409);
  } catch (error) {
    if (isDayFullError(error)) {
      try {
        const repeated = await replayResponse();
        if (repeated) return repeated;
        const summary = await daySummary(input.branchId, input.date);
        return json({ error: fullDayMessage(summary.capacity), code: "DAY_FULL", ...summary }, 409);
      } catch { /* Fall through to a safe temporary-failure response. */ }
    }
    return json({ error: "Не удалось сохранить заявку. Повторите попытку позже или позвоните нам." }, 503);
  }
}

export async function GET() {
  return json({ error: "Просмотр записей недоступен." }, 405);
}
