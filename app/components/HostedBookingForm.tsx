import { bookingFormAddress } from "../../lib/booking-form";

export default function HostedBookingForm({ url, branchId, service, admin = false }: { url: string; branchId?: string; service?: string; admin?: boolean }) {
  const src = bookingFormAddress(url, branchId, service, admin);
  return <section className={admin ? "hosted-booking hosted-booking-admin" : "booking-section hosted-booking"} id="booking">
    <div className="wrap">
      {!admin && <div className="hosted-booking-heading"><span className="eyebrow">ОНЛАЙН-ЗАПИСЬ</span><h2>Оставьте заявку.</h2><p>Выберите отделение и день. Мы перезвоним и согласуем время.</p></div>}
      <iframe className="hosted-booking-frame" src={src} title={admin ? "Управление заявками сотрудником" : "Форма записи на шиномонтаж"} loading="lazy" referrerPolicy="strict-origin" />
      <p className="hosted-booking-link"><a href={src} target="_blank" rel="noreferrer">{admin ? "Открыть журнал отдельно" : "Открыть форму в новой вкладке"}</a></p>
    </div>
  </section>;
}
