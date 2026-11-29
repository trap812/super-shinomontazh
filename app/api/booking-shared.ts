import { isBranchId } from "../../lib/branches";

export const TIMEZONE = "Europe/Moscow";
export const SERVICE_IDS = ["tire-change", "tire-repair", "balancing", "wheel-straightening", "storage", "consultation"] as const;
export const SERVICE_NAMES: Record<string, string> = {
  "tire-change": "Сезонный шиномонтаж", "tire-repair": "Ремонт шин", balancing: "Балансировка колёс",
  "wheel-straightening": "Правка дисков", storage: "Хранение шин", consultation: "Консультация",
};

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export function dateRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const value = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  const minDate = `${value("year")}-${value("month")}-${value("day")}`;
  const end = new Date(`${minDate}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 29);
  return { minDate, maxDate: end.toISOString().slice(0, 10), currentHour: Number(value("hour")) };
}

export function validDate(date: string, now = new Date()) {
  if (!validCalendarDate(date)) return false;
  const range = dateRange(now);
  return date >= range.minDate && date <= range.maxDate;
}

export function validCalendarDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function safeSameOrigin(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

export type BookingInput = {
  branchId: string; customerName: string; carBrand: string; phone: string; email: string; service: string;
  date: string; comment: string | null; idempotencyKey: string;
};

export function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const rawPhone = value.trim();
  if (!/^[+\d\s()\-]+$/.test(rawPhone) || rawPhone.length > 40) return null;
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.length === 10) digits = `7${digits}`;
  if (digits.length === 11 && digits.startsWith("8")) digits = `7${digits.slice(1)}`;
  return /^[1-9]\d{9,14}$/.test(digits) ? `+${digits}` : null;
}

export function parseBooking(value: unknown, headerKey: string | null): BookingInput | string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "Проверьте данные записи.";
  const body = value as Record<string, unknown>;
  const field = (key: string) => typeof body[key] === "string" ? body[key].trim() : "";
  const branchId = field("branchId");
  if (!isBranchId(branchId)) return "Выберите филиал из списка.";
  const customerName = field("customerName");
  if (customerName.length < 2 || customerName.length > 100) return "Укажите имя от 2 до 100 символов.";
  const carBrand = field("carBrand");
  if (carBrand.length < 2 || carBrand.length > 80) return "Укажите марку автомобиля от 2 до 80 символов.";
  const phone = normalizePhone(body.phone);
  if (!phone) return "Проверьте номер телефона.";
  const email = field("email");
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Укажите корректную электронную почту.";
  const service = field("service");
  if (!(SERVICE_IDS as readonly string[]).includes(service)) return "Выберите услугу из списка.";
  const date = field("date");
  if (!validDate(date)) return "Выберите день в ближайшие 30 дней.";
  const comment = field("comment");
  if (comment.length > 1000) return "Комментарий должен быть не длиннее 1000 символов.";
  if (body.consent !== true) return "Для записи необходимо согласие на обработку контактных данных.";
  const idempotencyKey = headerKey?.trim() || field("idempotencyKey");
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) return "Обновите страницу и повторите запись.";
  return { branchId, customerName, carBrand, phone, email, service, date, comment: comment || null, idempotencyKey };
}

export async function bookingHash(input: BookingInput) {
  const { idempotencyKey: _key, ...details } = input;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(details)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
