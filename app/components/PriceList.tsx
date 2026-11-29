"use client";
import { useState } from "react";
import { CalendarDays, Info } from "lucide-react";
import prices from "../../lib/prices.json";
import "./prices.css";

export const PRICE_CATEGORIES = [
  { id: "change", label: "Смена шин" },
  { id: "repair", label: "Ремонт шин" },
  { id: "disks", label: "Ремонт дисков" },
  { id: "moto", label: "Мото" },
  { id: "other", label: "Хранение и другое" },
] as const;
type Category = (typeof PRICE_CATEGORIES)[number]["id"];
type PriceRow = { name: string; price: string | number | null };
type MatrixRow = { name: string; prices: (string | null)[] };
const formatNumber = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
function priceText(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "" || value === "--") return "Уточните у мастера";
  if (typeof value === "number") return `от ${formatNumber(value)} ₽`;
  const text = value.trim();
  if (/уточн|дефект|мастер/i.test(text)) return text;
  return `${text.replace(/\s*(₽|руб\.?|рублей)\s*$/i, "").replace(/\d+/g, n => formatNumber(Number(n)))} ₽`;
}
function PriceTable({ title, rows, note }: { title: string; rows: PriceRow[]; note?: string }) {
  return <div className="price-table-block"><h3>{title}</h3>{note && <p className="price-table-note">{note}</p>}<table className="price-table"><thead><tr><th scope="col">Работа</th><th scope="col">Стоимость</th></tr></thead><tbody>{rows.map((row, i) => <tr key={`${row.name}-${i}`}><th scope="row">{row.name}</th><td className={row.price === null ? "price-unspecified" : ""}>{priceText(row.price)}</td></tr>)}</tbody></table></div>;
}
export default function PriceList({ onSelectService }: { onSelectService?: (id: string) => void } = {}) {
  const [category, setCategory] = useState<Category>("change");
  const [vehicle, setVehicle] = useState("r16");
  const [material, setMaterial] = useState<"steel" | "alloy">("alloy");
  const [wheels, setWheels] = useState<2 | 4>(4);
  const index = prices.vehicleTypes.findIndex(v => v.id === vehicle);
  const column = index < 0 ? 3 : index;
  const bookingService = {change:"tire-change",repair:"tire-repair",disks:"wheel-straightening",moto:"consultation",other:"consultation"}[category];
  const vehicleLabel = prices.vehicleTypes[column]?.label || "R16";
  const packageKey = `${material}${wheels}` as keyof typeof prices.change;
  const packagePrice = prices.change[packageKey][column];
  const additional = (prices as typeof prices & { additional?: PriceRow[] }).additional ?? [];
  const matrixRows = (rows: MatrixRow[]): PriceRow[] => rows.map(row => ({ name: row.name, price: row.prices[column] ?? null }));
  const sizeControl = <label className="price-control"><span>Размер и тип автомобиля</span><select data-price-size value={vehicle} onChange={e => setVehicle(e.target.value)}><optgroup label="Легковой автомобиль">{prices.vehicleTypes.filter(v => /^r\d/i.test(v.id)).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</optgroup><optgroup label="Другие автомобили">{prices.vehicleTypes.filter(v => !/^r\d/i.test(v.id)).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}</optgroup></select></label>;
  return <section id="prices" className="prices-section" data-price-list>
    <div className="wrap">
      <div className="prices-heading"><div><span className="eyebrow">ПРАЙС-ЛИСТ</span><h2>Стоимость работ.<br/><em>В деталях.</em></h2></div><p>Выберите услугу и параметры колёс.<br/>Стоимость подтвердит сотрудник при звонке.</p></div>
      <div className="price-tabs" aria-label="Категории прайс-листа">{PRICE_CATEGORIES.map(tab => <button type="button" key={tab.id} data-price-tab={tab.id} className={category === tab.id ? "active" : ""} aria-pressed={category === tab.id} aria-controls={`price-panel-${tab.id}`} onClick={() => setCategory(tab.id)}>{tab.label}</button>)}</div>
      <div className="price-panel" id={`price-panel-${category}`} data-price-category={category}>
        {(category === "change" || category === "repair" || category === "disks") && <div className={`price-controls ${category !== "change" ? "price-controls-single" : ""}`}>
          {sizeControl}
          {category === "change" && <><label className="price-control"><span>Тип дисков</span><select data-price-material value={material} onChange={e => setMaterial(e.target.value as "steel" | "alloy")}><option value="steel">Стальные</option><option value="alloy">Литые</option></select></label><label className="price-control"><span>Количество колёс</span><select data-price-wheels value={wheels} onChange={e => setWheels(Number(e.target.value) as 2 | 4)}><option value="2">2 колеса</option><option value="4">4 колеса</option></select></label></>}
        </div>}
        {category === "change" && <>
          <div className="price-estimate" aria-live="polite"><div><span className="price-estimate-label">Ориентировочная стоимость · {vehicleLabel}</span><p><span>от </span><strong data-price-total>{formatNumber(packagePrice)}</strong><span> ₽</span></p><span className="price-estimate-caption">за {wheels} колеса · {material === "steel" ? "стальные" : "литые"} диски</span><span className="price-estimate-disclaimer">Без надбавок и дополнительных работ</span></div><div className="price-estimate-aside"><p>Ориентир из пакетного прайс-листа.<br/>Дополнительные работы оплачиваются отдельно.</p><a className="button primary" href="#booking" onClick={() => onSelectService?.(bookingService)}><CalendarDays size={18}/> Оставить заявку</a></div></div>
          <PriceTable title={`Отдельные операции · ${vehicleLabel}`} rows={matrixRows(prices.operations)} note="Цены за одно колесо. Это отдельные позиции прайса, они не прибавляются к пакету автоматически."/>
          {additional.length > 0 && <details className="price-additional"><summary>Дополнительные работы</summary><PriceTable title="Отдельные операции" rows={additional} note="Дополнительные работы оплачиваются отдельно. Их необходимость и стоимость согласуем перед началом."/></details>}
        </>}
        {category === "repair" && <>
          <PriceTable title={`Ремонт одного прокола или пореза · ${vehicleLabel}`} rows={matrixRows(prices.repair.complete)} note="В этом разделе исходного прайса перечислены снятие колеса, балансировка, герметизация и установка камеры. Состав работ и итоговую стоимость уточнит мастер."/>
          <PriceTable title="Отдельные ремонтные работы" rows={[...matrixRows(prices.repair.bySize),...prices.repair.simple]} note="Самостоятельные позиции прайса. Не являются ценой полного ремонта колеса и не суммируются с пакетами автоматически."/>
        </>}
        {category === "disks" && <>
          <PriceTable title={`Ремонт диска с монтажными работами · ${vehicleLabel}`} rows={matrixRows(prices.disks.full)} note="В исходном прайсе указаны снятие, монтаж и демонтаж, балансировка, герметик и установка. Окончательная стоимость — после осмотра."/>
          <PriceTable title={`Ремонт диска без монтажных работ · ${vehicleLabel}`} rows={matrixRows(prices.disks.only)}/>
        </>}
        {category === "moto" && <PriceTable title="Мотоколёса и мотодиски" rows={prices.moto} note="Диаметры R13–R20. Снятие колёс с мотоцикла и установку на мотоцикл не выполняют. Стоимость ремонта диска оценивается после осмотра."/>}
        {category === "other" && <>
          <PriceTable title="Сезонное хранение · 6 месяцев" rows={prices.storage.flatMap(row => row.groups.map(group => ({ name: `${row.name} · ${group.label}`, price: group.price })))} note="Стоимость за комплект из 4 шин. Условия приёма и выдачи уточните у сотрудника."/>
          <PriceTable title="Автокондиционер" rows={prices.extras}/>
        </>}
        {category !== "change" && <div className="price-category-action"><a className="button primary" href="#booking" onClick={() => onSelectService?.(bookingService)}><CalendarDays size={18}/> Оставить заявку</a><span>Сотрудник перезвонит и согласует время визита.</span></div>}
        {category!=="other"&&<div className="price-surcharge"><Info size={18}/><p>{prices.surcharge} Наценка показана отдельно и не включена в суммы выше. Применимость уточнит сотрудник.</p></div>}
      </div>
      <div className="prices-footer"><p>Цены перенесены со страницы прайс-листа. На разных страницах исходного сайта есть расхождения; стоимость подтвердит сотрудник при звонке.</p><a href={prices.sourceUrl} target="_blank" rel="noreferrer">Посмотреть исходный прайс-лист</a></div>
    </div>
  </section>;
}



