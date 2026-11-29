import { env } from "cloudflare:workers";
import { json } from "./booking-shared";

export async function requireAdmin(request: Request): Promise<Response | null> {
  const configured = (env as typeof env & { ADMIN_TOKEN?: string }).ADMIN_TOKEN;
  if (!configured) return json({ error: "Доступ сотрудника ещё не настроен." }, 503);
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!provided || provided.length > 2048) return json({ error: "Требуется ключ доступа сотрудника." }, 401);
  // Hash to equal-length byte arrays before a constant-time comparison.
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(configured)),
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
  ]);
  const first = new Uint8Array(left);
  const second = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < first.length; index++) difference |= first[index] ^ second[index];
  return difference === 0 ? null : json({ error: "Неверный ключ доступа сотрудника." }, 401);
}
