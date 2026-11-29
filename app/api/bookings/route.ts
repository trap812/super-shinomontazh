import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { bookings } from "../../../db/schema";
import { notifyBooking } from "../booking-email";
import { bookingHash, json, parseBooking, safeSameOrigin } from "../booking-shared";

const successMessage = "Запись сохранена. Ждём вас в выбранное время.";

export async function POST(request: Request) {
  if (!safeSameOrigin(request)) return json({ error: "Отправьте заявку через форму на сайте." }, 403);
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
  try {
    const db = getDb();
    const requestHash = await bookingHash(input);
    // Unique indexes arbitrate simultaneous requests in D1; no read-then-insert race.
    const inserted = await db.insert(bookings).values({
      ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString(), status: "confirmed", requestHash,
    }).onConflictDoNothing().returning({ id: bookings.id, status: bookings.status });
    if (inserted[0]) {
      const emailStatus = await notifyBooking(inserted[0].id, input);
      return json({ ...inserted[0], message: successMessage, emailStatus }, 201);
    }
    const previous = await db.select({ id: bookings.id, status: bookings.status, requestHash: bookings.requestHash })
      .from(bookings).where(eq(bookings.idempotencyKey, input.idempotencyKey)).limit(1);
    if (previous[0]) {
      if (previous[0].requestHash !== requestHash) return json({ error: "Эта попытка записи уже использована. Обновите форму." }, 409);
      if (previous[0].status === "cancelled") return json({ error: "Эта запись отменена. Создайте новую запись.", code: "BOOKING_CANCELLED" }, 409);
      if (previous[0].status === "pending") return json({
        id: previous[0].id, status: "pending", message: "Заявка ожидает подтверждения сотрудником.", repeated: true, emailStatus: "pending",
      });
      const emailStatus = await notifyBooking(previous[0].id, input);
      return json({ id: previous[0].id, status: previous[0].status, message: successMessage, repeated: true, emailStatus });
    }
    return json({ error: "Это время уже занято. Выберите другое время.", code: "SLOT_TAKEN" }, 409);
  } catch {
    return json({ error: "Не удалось сохранить заявку. Повторите попытку позже или позвоните нам." }, 503);
  }
}

export async function GET() {
  return json({ error: "Просмотр записей недоступен." }, 405);
}
