import { dateRange, json, validDate } from "../booking-shared";
import { daySummary } from "../day-capacity";

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  const range = dateRange();
  if (!validDate(date)) return json({ error: "Выберите день в ближайшие 30 дней.", minDate: range.minDate, maxDate: range.maxDate }, 400);
  try {
    return json(await daySummary(date));
  } catch {
    return json({ error: "Календарь временно недоступен. Попробуйте позже или позвоните нам." }, 503);
  }
}
