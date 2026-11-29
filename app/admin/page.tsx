"use client";
import { useEffect, useState } from "react";

type Booking = {id:string;customerName:string;phone:string;email:string;carBrand:string|null;service:string;date:string;comment:string|null;status:string;createdAt:string};
type Day = {date:string;capacity:number;booked:number;remaining:number;available:boolean};
const labels:Record<string,string>={pending:"Ожидает звонка",confirmed:"Согласована",cancelled:"Отменена"};
const services:Record<string,string>={"tire-change":"Шиномонтаж","tire-repair":"Ремонт шин",balancing:"Балансировка","wheel-straightening":"Правка дисков",storage:"Хранение",consultation:"Консультация"};
function dayName(value:string){return new Date(value+"T12:00:00+03:00").toLocaleDateString("ru-RU",{day:"numeric",month:"long"});}
export default function Admin(){
  const[token,setToken]=useState("");
  const[items,setItems]=useState<Booking[]>([]);
  const[loaded,setLoaded]=useState(false);
  const[busy,setBusy]=useState(false);
  const[error,setError]=useState("");
  const[date,setDate]=useState("");
  const[dates,setDates]=useState<string[]>([]);
  const[day,setDay]=useState<Day|null>(null);
  const[capacity,setCapacity]=useState("8");
  const[notice,setNotice]=useState("");
  useEffect(()=>{const start=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());setDate(start);setDates(Array.from({length:30},(_,i)=>{const d=new Date(start+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10);}));},[]);
  async function request<T>(path:string,options:RequestInit={}){
    const response=await fetch(path,{...options,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...options.headers},cache:"no-store"});
    const data=await response.json() as T&{error?:string};
    if(!response.ok)throw new Error(data.error||"Не удалось выполнить действие.");
    return data;
  }
  async function refresh(){
    const results=await Promise.all([request<{bookings:Booking[]}>("/api/admin/bookings"+(date?"?date="+date:"")),date?request<Day>("/api/admin/days?date="+date):Promise.resolve(null)]);
    setItems(results[0].bookings);setDay(results[1]);if(results[1])setCapacity(String(results[1].capacity));setLoaded(true);
  }
  async function load(e?:React.FormEvent){e?.preventDefault();setBusy(true);setError("");setNotice("");try{await refresh();}catch(e){setError(e instanceof Error?e.message:"Ошибка соединения.");}finally{setBusy(false);}}
  async function change(id:string,status:string){setBusy(true);setError("");setNotice("");try{await request("/api/admin/bookings/"+id,{method:"PATCH",body:JSON.stringify({status})});await refresh();setNotice(status==="cancelled"?"Запись отменена. Место в этом дне освободилось.":"Статус обновлён.");}catch(e){setError(e instanceof Error?e.message:"Ошибка соединения.");}finally{setBusy(false);}}
  async function saveCapacity(e:React.FormEvent){e.preventDefault();if(!day)return;setBusy(true);setError("");setNotice("");try{await request("/api/admin/days",{method:"PUT",body:JSON.stringify({date:day.date,capacity:Number(capacity)})});await refresh();setNotice("Лимит на выбранный день сохранён.");}catch(e){setError(e instanceof Error?e.message:"Ошибка соединения.");}finally{setBusy(false);}}
  return <main className="admin-shell">
    <style>{`.admin-shell{max-width:1200px;margin:0 auto;padding:48px 24px;color:#173552;font-family:Arial,sans-serif}.admin-shell h1{font-size:40px;line-height:1.2;margin:28px 0 12px}.admin-shell p{line-height:1.6}.admin-shell form{display:flex;align-items:end;gap:16px;flex-wrap:wrap;background:#eef6fc;padding:24px;border-radius:20px;margin:28px 0}.admin-shell label{display:grid;gap:8px;font-size:14px;flex:1;min-width:170px}.admin-shell input,.admin-shell select{font:inherit;padding:13px;border:1px solid #b9d2e5;background:white;border-radius:9px;min-width:0}.admin-shell button{padding:14px 22px;border:0;border-radius:9px;background:#245c91;color:white;font:inherit;cursor:pointer}.admin-shell button:disabled{opacity:.5;cursor:wait}.admin-shell .admin-row{padding:22px 0;border-bottom:1px solid #d5e5f0;display:grid;grid-template-columns:150px 1fr 1fr 170px;gap:20px;align-items:start}.admin-shell .admin-row p{margin:5px 0;font-size:16px}.admin-shell .admin-row a{color:#245c91;overflow-wrap:anywhere}.admin-shell .admin-date{font-size:21px;font-weight:bold}.admin-shell .admin-comment{white-space:pre-wrap;overflow-wrap:anywhere}.admin-shell .admin-error{background:#fff1ef;color:#8a3529;padding:16px;border-radius:10px}.admin-shell .admin-notice{background:#edf7f2;padding:16px;border-radius:10px}.admin-shell .admin-top{display:flex;justify-content:space-between;align-items:center;gap:16px}.admin-shell .admin-out{background:#e8f2fa;color:#173552}.admin-day{border:1px solid #d5e5f0;border-radius:20px;padding:24px;margin:24px 0}.admin-day h2{font-size:26px;margin:0 0 20px}.admin-stats{display:flex;gap:28px;flex-wrap:wrap}.admin-stats div{display:grid;gap:6px}.admin-stats strong{font-size:28px}.admin-shell .admin-day form{margin:22px 0 12px;padding:18px}.admin-day .day-warning{color:#8a5426}.admin-day small{font-size:14px;line-height:1.6}.admin-shell .admin-row .legacy{font-size:14px;color:#647c91}@media(max-width:700px){.admin-shell .admin-row{grid-template-columns:1fr 1fr}.admin-shell h1{font-size:30px}.admin-shell form{padding:18px}.admin-shell .admin-row select{width:100%}.admin-day{padding:18px}.admin-stats{gap:20px}}`}</style>
    <div className="admin-top"><a href="/">Супер шиномонтаж 24</a>{loaded&&<button className="admin-out" onClick={()=>{setToken("");setItems([]);setLoaded(false);setDay(null);setNotice("");setError("");}}>Выйти</button>}</div>
    <h1>Журнал записи</h1><p>Клиент выбирает день и оставляет марку автомобиля. Перезвоните ему в ближайшее время и согласуйте время визита. В дневной лимит входят новые и согласованные заявки. Отмена автоматически освобождает место.</p>
    <form onSubmit={load}><label>Ключ сотрудника<input type="password" autoComplete="off" required value={token} disabled={busy} onChange={e=>{setToken(e.target.value);setLoaded(false);setDay(null);setItems([]);}}/></label><label>День<select value={date} disabled={busy} onChange={e=>{setDate(e.target.value);setDay(null);setLoaded(false);setItems([]);setNotice("");}}><option value="">Все дни</option>{dates.map(d=><option value={d} key={d}>{dayName(d)}</option>)}</select></label><button disabled={busy}>{busy?"Загрузка…":loaded?"Обновить":"Открыть журнал"}</button></form>
    {error&&<p role="alert" className="admin-error">{error}</p>}{notice&&<p role="status" className="admin-notice">{notice}</p>}
    {loaded&&day&&<section className="admin-day"><h2>Загрузка на {dayName(day.date)}</h2><div className="admin-stats"><div><strong>{day.booked}</strong><span>активных заявок</span></div><div><strong>{day.capacity}</strong><span>лимит на день</span></div><div><strong>{day.remaining}</strong><span>свободных мест</span></div></div>{!day.available&&<p className="day-warning">Вероятно, это загруженный день. Онлайн-запись на эту дату закрыта.</p>}<form onSubmit={saveCapacity}><label>Лимит на этот день (0–8)<input type="number" required min={0} max={8} step={1} value={capacity} disabled={busy} onChange={e=>setCapacity(e.target.value)}/></label><button disabled={busy}>Сохранить лимит</button></form><small>По умолчанию принимаем не более 8 заявок в день. Ноль закрывает онлайн-запись. Если уменьшить лимит ниже числа заявок, существующие записи сохранятся. Чтобы вернуть место после отмены визита, измените статус заявки на «Отменена».</small></section>}
    {loaded&&<p aria-live="polite">Всего заявок: {items.length}{items.length===200?" · Показаны первые 200, выберите день":""}</p>}{loaded&&!items.length&&<p>На выбранный день заявок пока нет.</p>}
    {items.map(item=><article className="admin-row" key={item.id}><div><div className="admin-date">{dayName(item.date)}</div><p>{labels[item.status]}</p></div><div><strong>{item.customerName}</strong><p><a href={"tel:"+item.phone}>{item.phone}</a></p><p><a href={"mailto:"+item.email}>{item.email}</a></p></div><div><strong>{item.carBrand||"Марка не указана"}</strong><p>{services[item.service]??item.service}</p>{!item.carBrand&&<p className="legacy">Заявка из предыдущей версии формы</p>}{item.comment&&<p className="admin-comment">{item.comment}</p>}<p className="legacy">№ {item.id.slice(0,8)}</p></div><label>Статус<select aria-label={"Статус заявки "+item.customerName} value={item.status} disabled={busy} onChange={e=>change(item.id,e.target.value)}>{Object.entries(labels).map(([key,value])=><option value={key} key={key}>{value}</option>)}</select></label></article>)}
  </main>;
}
