import { env } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { emailOutbox } from "../../db/schema";
import { BookingInput, SERVICE_NAMES } from "./booking-shared";

export type EmailStatus = "sent" | "partial" | "failed" | "not_configured" | "pending";
type MailEnv = { RESEND_API_KEY?: string; MAIL_FROM?: string; BOOKING_NOTIFICATION_EMAIL?: string };

// Called only after a booking is durable. Email failure must not discard a booking.
export async function notifyBooking(bookingId: string, input: BookingInput): Promise<EmailStatus> {
  try {
    const db = getDb();
    const config = env as typeof env & MailEnv;
    const now = new Date().toISOString();
    await db.insert(emailOutbox).values((["customer", "business"] as const).map((kind) => ({
      id: crypto.randomUUID(), bookingId, kind, status: "pending" as const, createdAt: now, updatedAt: now,
    }))).onConflictDoNothing();

    if (!config.RESEND_API_KEY || !config.MAIL_FROM) {
      await db.update(emailOutbox).set({ status: "not_configured", updatedAt: now })
        .where(and(eq(emailOutbox.bookingId, bookingId), inArray(emailOutbox.status, ["pending", "failed", "not_configured"])));
      return "not_configured";
    }

    const service = SERVICE_NAMES[input.service] ?? input.service;
    const readableDate = input.date.split("-").reverse().join(".");
    const details = `${service}\nДата и время: ${readableDate}, ${input.time} (время Санкт-Петербурга)\nАдрес: Санкт-Петербург, Ленинский проспект, 141\nТелефон: +7 (921) 363-20-25\nНомер записи: ${bookingId}`;
    for (const kind of ["customer", "business"] as const) {
      // Claim each outbox item atomically. Concurrent retries cannot send it twice.
      const claimed = await db.update(emailOutbox).set({
        status: "sending", attempts: sql`${emailOutbox.attempts} + 1`, updatedAt: new Date().toISOString(),
      }).where(and(eq(emailOutbox.bookingId, bookingId), eq(emailOutbox.kind, kind),
        inArray(emailOutbox.status, ["pending", "failed", "not_configured"])))
        .returning({ id: emailOutbox.id });
      if (!claimed[0]) continue;
      let status: "sent" | "failed" = "failed";
      let providerId: string | null = null;
      try {
        const isCustomer = kind === "customer";
        const text = isCustomer
          ? `${input.customerName}, ваша запись в Супер Шиномонтаж 24 подтверждена. Ждём вас в выбранное время!\n\n${details}\n\nДля отмены или переноса записи позвоните нам: +7 (921) 363-20-25. Дополнительного звонка для подтверждения не требуется.\nКарточка и маршрут: https://yandex.ru/maps/org/super_shinomontazh_24/126459440271/`
          : `Новая запись с сайта.\n\n${details}\nКлиент: ${input.customerName}\nТелефон клиента: ${input.phone}\nEmail: ${input.email}\nКомментарий: ${input.comment || "—"}\n\nСтатус: подтверждена автоматически. Клиенту не требуется звонок для подтверждения.`;
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json",
            "Idempotency-Key": `booking-${bookingId}-${kind}`,
          },
          body: JSON.stringify({
            from: config.MAIL_FROM,
            to: [isCustomer ? input.email : (config.BOOKING_NOTIFICATION_EMAIL || "rooo.rol@inbox.ru")],
            subject: isCustomer ? "Запись подтверждена — Супер Шиномонтаж 24" : `Новая запись: ${readableDate} ${input.time}`,
            text,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (response.ok) {
          const result = await response.json() as { id?: string };
          if (result.id) { status = "sent"; providerId = result.id; }
        }
      } catch {
        // Keep only delivery state; never persist a provider error that may contain secrets.
      }
      await db.update(emailOutbox).set({ status, providerId, updatedAt: new Date().toISOString() })
        .where(eq(emailOutbox.id, claimed[0].id));
    }
    const results = await db.select({ status: emailOutbox.status }).from(emailOutbox)
      .where(eq(emailOutbox.bookingId, bookingId));
    if (results.length === 2 && results.every((row) => row.status === "sent")) return "sent";
    if (results.some((row) => row.status === "sent")) return "partial";
    if (results.some((row) => row.status === "sending" || row.status === "pending")) return "pending";
    return "failed";
  } catch {
    return "failed";
  }
}
