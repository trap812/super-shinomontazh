"use client";

import { useState } from "react";

type Booking = { id:string; customerName:string; phone:string; email:string; service:string; date:string; time:string; comment:string|null; status:string; createdAt:string };
const labels:Record<string,string> = {pending:"Новая заявка",confirmed:"Подтверждена",cancelled:"Отменена"};
const services:Record<string,string> = {"tire-change":"Шиномонтаж","tire-repair":"Ремонт шин",balancing:"Балансировка","wheel-straightening":"Правка дисков",storage:"Хранение",consultation:"Консультация"};

export default function Admin() {
  const [token,setToken]=useState("");
  const [items,setItems]=useState<Booking[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [date,setDate]=useState("");
  async function load(e?:React.FormEvent) {
    e?.preventDefault(); setBusy(true); setError("");
    try {
      const response=await fetch("/api/admin/bookings"+(date?"?date="+date:""),{headers:{Authorization:"Bearer "+token},cache:"no-store"});
      const data=await response.json() as {error?:string;bookings?:Booking[]}; if(!response.ok) throw new Error(data.error||"Не удалось загрузить записи");
      setItems(data.bookings??[]);setLoaded(true);
    } catch(e) {setError(e instanceof Error?e.message:"Ошибка соединения");} finally {setBusy(false);}
  }
  async function change(id:string,status:string) {
    setBusy(true);setError("");
    try {
      const response=await fetch("/api/admin/bookings/"+id,{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({status})});
      const data=await response.json() as {error?:string};if(!response.ok)throw new Error(data.error||"Не удалось изменить статус");
      await load();
    } catch(e){setError(e instanceof Error?e.message:"Ошибка соединения");} finally{setBusy(false);}
  }
  return <main className="admin-shell">
    <style>{`.admin-shell{max-width:1200px;margin:0 auto;padding:48px 24px;color:#173552;font-family:Arial,sans-serif}.admin-shell h1{font-size:40px;line-height:1.2;margin:28px 0 12px}.admin-shell p{line-height:1.6}.admin-shell form{display:flex;align-items:end;gap:16px;flex-wrap:wrap;background:#eef6fc;padding:24px;border-radius:20px;margin:28px 0}.admin-shell label{display:grid;gap:8px;font-size:14px;flex:1;min-width:180px}.admin-shell input,.admin-shell select{font:inherit;padding:13px;border:1px solid #b9d2e5;background:white;border-radius:9px;min-width:0}.admin-shell button{padding:14px 22px;border:0;border-radius:9px;background:#245c91;color:white;font:inherit;cursor:pointer}.admin-shell button:disabled{opacity:.5;cursor:wait}.admin-shell .admin-row{padding:22px 0;border-bottom:1px solid #d5e5f0;display:grid;grid-template-columns:150px 1fr 1fr 160px;gap:20px;align-items:start}.admin-shell .admin-row p{margin:5px 0;font-size:15px}.admin-shell .admin-row a{color:#245c91}.admin-shell .admin-date{font-size:21px;font-weight:bold}.admin-shell .admin-comment{white-space:pre-wrap;overflow-wrap:anywhere}.admin-shell .admin-error{background:#fff1ef;color:#8a3529;padding:16px;border-radius:10px}.admin-shell .admin-top{display:flex;justify-content:space-between;align-items:center}.admin-shell .admin-out{background:#e8f2fa;color:#173552}@media(max-width:700px){.admin-shell .admin-row{grid-template-columns:1fr 1fr}.admin-shell h1{font-size:30px}.admin-shell form{padding:18px}.admin-shell .admin-row select{width:100%}}`}</style>
    <div className="admin-top"><a href="/">Супер шиномонтаж 24</a>{loaded&&<button className="admin-out" onClick={()=>{setToken("");setItems([]);setLoaded(false);}}>Выйти</button>}</div>
    <h1>Журнал записи</h1><p>Записи с сайта в единой базе подтверждаются автоматически. Здесь можно изменить статус. Отмена освобождает время для новой записи.</p>
    <form onSubmit={load}><label>Ключ сотрудника<input type="password" autoComplete="off" required value={token} onChange={e=>setToken(e.target.value)}/></label><label>Дата (необязательно)<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><button disabled={busy}>{busy?"Загрузка…":loaded?"Обновить":"Открыть журнал"}</button></form>
    {error&&<p role="alert" className="admin-error">{error}</p>}
    {loaded&&<p aria-live="polite">Записей: {items.length}{items.length===200?" · Показаны первые 200, выберите дату":""}</p>}
    {loaded&&!items.length&&<p>На выбранную дату записей пока нет.</p>}
    {items.map(item=><article className="admin-row" key={item.id}><div><div className="admin-date">{item.date.split("-").reverse().join(".")}</div><p>{item.time} · МСК</p><p>{labels[item.status]}</p></div><div><strong>{item.customerName}</strong><p><a href={"tel:"+item.phone}>{item.phone}</a></p><p><a href={"mailto:"+item.email}>{item.email}</a></p></div><div><strong>{services[item.service]??item.service}</strong>{item.comment&&<p className="admin-comment">{item.comment}</p>}<p>№ {item.id.slice(0,8)}</p></div><label>Статус<select aria-label={"Статус заявки "+item.customerName} value={item.status} disabled={busy} onChange={e=>change(item.id,e.target.value)}>{Object.entries(labels).map(([key,value])=><option value={key} key={key}>{value}</option>)}</select></label></article>)}
  </main>;
}
