import { env } from "cloudflare:workers";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../../db";
import { emailOutbox } from "../../db/schema";
import { BookingInput, SERVICE_NAMES } from "./booking-shared";
import { branchById, isBranchId } from "../../lib/branches";

export type EmailStatus = "sent" | "partial" | "failed" | "not_configured" | "pending";
type MailEnv = { RESEND_API_KEY?: string; MAIL_FROM?: string; BOOKING_NOTIFICATION_EMAIL?: string };

// Replays only inspect delivery state. They must never send stale client input
// after a staff member has edited contact details or moved the booking.
export async function readBookingEmailStatus(bookingId: string): Promise<EmailStatus> {
  try {
    const results = await getDb().select({ status: emailOutbox.status }).from(emailOutbox)
      .where(eq(emailOutbox.bookingId, bookingId));
    if (results.length < 2 || results.some((row) => row.status === "sending" || row.status === "pending")) return "pending";
    if (results.every((row) => row.status === "sent")) return "sent";
    if (results.some((row) => row.status === "sent")) return "partial";
    if (results.every((row) => row.status === "not_configured")) return "not_configured";
    return "failed";
  } catch { return "pending"; }
}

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
      return readBookingEmailStatus(bookingId);
    }

    const service = SERVICE_NAMES[input.service] ?? input.service;
    if (!isBranchId(input.branchId)) return "failed";
    const branch = branchById(input.branchId);
    const branchPhone = branch.phones[0] || "+7 (921) 363-20-25";
    const readableDate = input.date.split("-").reverse().join(".");
    const details = `${service}\nФилиал: ${branch.name}\nЖелаемый день: ${readableDate}\nМарка автомобиля: ${input.carBrand}\nАдрес: Санкт-Петербург, ${branch.address}\nТелефон: ${branchPhone}\nНомер заявки: ${bookingId}`;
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
          ? `${input.customerName}, ваша заявка в Супер Шиномонтаж 24 получена.\n\n${details}\n\nСотрудник вскоре перезвонит по номеру ${input.phone}, чтобы согласовать приезд. Это подтверждение получения заявки, точное время ещё не согласовано.\nДля отмены или изменения заявки позвоните нам: ${branchPhone}.\nКарточка и маршрут: ${branch.mapUrl}`
          : `Новая заявка с сайта.\n\n${details}\nКлиент: ${input.customerName}\nТелефон клиента: ${input.phone}\nEmail: ${input.email}\nКомментарий: ${input.comment || "—"}\n\nСтатус: ожидает обратного звонка. Свяжитесь с клиентом, чтобы согласовать приезд.`;
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json",
            "Idempotency-Key": `booking-${bookingId}-${kind}`,
          },
          body: JSON.stringify({
            from: config.MAIL_FROM,
            to: [isCustomer ? input.email : (config.BOOKING_NOTIFICATION_EMAIL || "rooo.rol@inbox.ru")],
            subject: isCustomer ? "Заявка получена — Супер Шиномонтаж 24" : `Новая заявка: ${branch.name}, ${readableDate}, ${input.carBrand}`,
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
    return readBookingEmailStatus(bookingId);
  } catch {
    return "failed";
  }
}
