import { isBranchId } from "./branches";

/** Public form address only; employee keys never belong in this configuration. */
export function normalizeBookingFormUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
    const googleScript = url.hostname === "script.google.com" && /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname);
    const googleForm = url.hostname === "docs.google.com" && /^\/forms\/d\/(?:e\/)?[A-Za-z0-9_-]+\/viewform$/.test(url.pathname);
    const yandexForm = url.hostname === "forms.yandex.ru" && /^\/(?:u|cloud)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    return googleScript || googleForm || yandexForm ? url.href : null;
  } catch { return null; }
}

export function isGoogleBookingApp(value: string): boolean {
  return new URL(value).hostname === "script.google.com";
}

export function bookingFormAddress(value: string, branchId = "leninsky", service = "tire-change", admin = false): string {
  const url = new URL(value);
  if (isGoogleBookingApp(value)) {
    url.searchParams.set("branchId", isBranchId(branchId) ? branchId : "leninsky");
    url.searchParams.set("service", service);
    if (admin) url.searchParams.set("admin", "1");
    else url.searchParams.delete("admin");
  } else if (url.hostname === "docs.google.com") url.searchParams.set("embedded", "true");
  return url.href;
}
