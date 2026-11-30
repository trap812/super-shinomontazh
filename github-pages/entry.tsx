import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import Home from "../app/page";
import Admin from "../app/admin/page";
import HostedBookingForm from "../app/components/HostedBookingForm";
import { normalizeBookingFormUrl, isGoogleBookingApp } from "../lib/booking-form";
import { API_UNAVAILABLE, createApiFetch, normalizeApiBase } from "./api-client";

declare global { interface Window { SUPER_SHINOMONTAZH_CONFIG?: { API_BASE?: string; BOOKING_FORM_URL?: string } } }
const BASE_PATH = "/super-shinomontazh/";
const apiBase = window.SUPER_SHINOMONTAZH_CONFIG?.API_BASE ?? "";
const apiConnected = !!normalizeApiBase(apiBase);
const bookingFormUrl = normalizeBookingFormUrl(window.SUPER_SHINOMONTAZH_CONFIG?.BOOKING_FORM_URL);
window.fetch = createApiFetch(apiBase, location.origin, BASE_PATH, window.fetch.bind(window));
const isAdmin = new URLSearchParams(location.search).get("admin") === "1";

function Site() {
  const [bannerHost, setBannerHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (isAdmin || apiConnected || bookingFormUrl) return;
    const form = document.querySelector<HTMLElement>("#booking .booking-card");
    if (!form) return;
    const host = document.createElement("div");
    form.insertBefore(host, form.firstChild); setBannerHost(host);
    return () => { host.parentNode?.removeChild(host); };
  }, []);
  return <>
    {isAdmin ? <><div className="pages-admin-return"><a href={BASE_PATH}>На сайт шиномонтажа</a>{!apiConnected && !bookingFormUrl && <p>{API_UNAVAILABLE}</p>}</div>{bookingFormUrl && isGoogleBookingApp(bookingFormUrl) ? <HostedBookingForm url={bookingFormUrl} admin /> : <Admin />}</> : <Home bookingFormUrl={bookingFormUrl ?? undefined} />}
    {bannerHost && createPortal(<aside className="pages-booking-notice" role="status"><strong>Заявки пока принимаем по телефону</strong><p>{API_UNAVAILABLE}</p><a href="tel:+79213632025">Позвонить мастеру</a></aside>, bannerHost)}
    <nav className="pages-staff-link" aria-label="Доступ сотрудника"><a href={isAdmin ? BASE_PATH : BASE_PATH + "?admin=1"}>{isAdmin ? "Вернуться на сайт" : "Сотрудникам: журнал записи"}</a></nav>
  </>;
}
const container = document.getElementById("site-root");
if (!container) throw new Error("Site root missing");
createRoot(container).render(<Site />);

