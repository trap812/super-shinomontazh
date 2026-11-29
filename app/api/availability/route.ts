import { dateRange, json, validDate } from "../booking-shared";
import { daySummary } from "../day-capacity";
import { isBranchId } from "../../../lib/branches";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const date = params.get("date") ?? "";
  const branchId = params.get("branchId") ?? "";
  if (!isBranchId(branchId)) return json({ error: "Выберите филиал из списка." }, 400);
  const range = dateRange();
  if (!validDate(date)) return json({ error: "Выберите день в ближайшие 30 дней.", minDate: range.minDate, maxDate: range.maxDate }, 400);
  try {
    return json(await daySummary(branchId, date));
  } catch {
    return json({ error: "Календарь временно недоступен. Попробуйте позже или позвоните нам." }, 503);
  }
}
