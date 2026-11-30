/* Schema V1. Standalone Google Apps Script; deploy as owner, access Anyone. */
var SCHEMA_VERSION_ = 'V1';
var BOOKING_HEADERS_ = ['id','branchId','date','customerName','phone','carBrand','email','service','comment','status','createdAt','idempotencyKey','requestHash','emailStatus'];
var BRANCHES_ = [
  {id:'leninsky',name:'Ленинский, 141',address:'Санкт-Петербург, Ленинский проспект, 141'},
  {id:'veteranov',name:'Народного Ополчения, 30',address:'Санкт-Петербург, проспект Народного Ополчения, 30'},
  {id:'avtovo',name:'Краснопутиловская, 63',address:'Санкт-Петербург, Краснопутиловская улица, 63'}
];
var SERVICES_ = [
  {id:'tire-change',name:'Сезонный шиномонтаж'},{id:'tire-repair',name:'Ремонт шин'},
  {id:'balancing',name:'Балансировка колёс'},{id:'wheel-straightening',name:'Правка дисков'},
  {id:'storage',name:'Хранение шин'},{id:'consultation',name:'Консультация'}
];
var PHONE_ = '+7 (909) 578-40-14';

// The editor hides underscore helpers from its Run dropdown. This public entry
// point may initialize storage only when the active user is the executing owner.
function initializeBooking() {
  requireOwner_();
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  return setupBooking_();
}

// Owner-only consent repair. Requests the existing mail scope, never sends mail.
function authorizeMailAccess() {
  requireOwner_();
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, ['https://www.googleapis.com/auth/script.send_mail']);
  return inspectMailAccess();
}

// Owner-only, read-only diagnosis. Never sends email or creates a booking/sheet.
function inspectMailAccess() {
  requireOwner_();
  try {
    var quota = MailApp.getRemainingDailyQuota();
    Logger.log('MailApp remaining daily recipient quota: ' + quota);
    return {ok:true,remainingDailyQuota:quota};
  } catch (error) {
    var message = safeMailDiagnostic_(error);
    Logger.log('MailApp quota check failed: ' + message);
    return {ok:false,message:message};
  }
}

function requireOwner_() {
  var active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  var effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!active || !effective || active !== effective) {
    throw new Error('Эта операция доступна только владельцу проекта из редактора Apps Script.');
  }
}

function safeMailDiagnostic_(error) {
  var message = error && typeof error.message === 'string' ? error.message : 'MailApp quota check failed.';
  var props = PropertiesService.getScriptProperties();
  ['ADMIN_TOKEN','BOOKING_SHEET_ID'].forEach(function (key) {
    var secret = props.getProperty(key);
    if (secret) message = message.split(secret).join('[redacted]');
  });
  return message.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]')
    .replace(/Bearer\s+[^\s,;]+/gi,'Bearer [redacted]')
    .replace(/((?:token|key|secret|password|authorization)\s*[=:]\s*)[^&\s,;]+/gi,'$1[redacted]')
    .replace(/[\r\n\t]/g,' ').slice(0,800);
}

// Private implementation: unavailable to google.script.run.
function setupBooking_() {
  return locked_(function () {
    var props = PropertiesService.getScriptProperties();
    var id = props.getProperty('BOOKING_SHEET_ID');
    var book = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Супер шиномонтаж — заявки');
    book.setSpreadsheetTimeZone('Europe/Moscow');
    if (!id) props.setProperty('BOOKING_SHEET_ID', book.getId());
    if (!props.getProperty('ADMIN_TOKEN')) props.setProperty('ADMIN_TOKEN', Utilities.getUuid() + Utilities.getUuid());
    if (!props.getProperty('NOTIFY_EMAIL')) props.setProperty('NOTIFY_EMAIL', 'rooo.rol@inbox.ru');
    ensureSheet_(book, 'Bookings', BOOKING_HEADERS_);
    ensureSheet_(book, 'Quotas', ['branchId','date','capacity']);
    var meta = ensureSheet_(book, 'Meta', ['key','value']);
    if (meta.getLastRow() === 1) meta.appendRow(['schemaVersion', SCHEMA_VERSION_]);
    var empty = book.getSheetByName('Sheet1');
    if (empty && empty.getLastRow() === 0) book.deleteSheet(empty);
    Logger.log(book.getUrl()); // Only the private sheet URL, never the token.
    return book.getUrl();
  });
}

function doGet(e) {
  var query = e && e.parameter || {};
  var template = HtmlService.createTemplateFromFile('Index');
  template.initialConfig = JSON.stringify({
    branches:BRANCHES_, services:SERVICES_, phone:PHONE_, dates:dateRange_(),
    initialBranch:branch_(query.branchId || query.branch) ? (query.branchId || query.branch) : 'leninsky',
    initialService:service_(query.service) ? query.service : 'tire-change', admin:String(query.admin) === '1'
  }).replace(/</g, '\\u003c');
  return template.evaluate().setTitle('Онлайн-запись — Супер шиномонтаж 24')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getAvailability(branchId, date) {
  return rpc_(function () {
    validateBranch_(branchId); validatePublicDate_(date);
    return locked_(function () { return summary_(book_(), branchId, date); });
  });
}

function submitBooking(input) {
  return rpc_(function () {
    var clean = validateBooking_(input);
    var hash = digest_(JSON.stringify(clean));
    var result = locked_(function () {
      var book = book_();
      var rows = records_(book.getSheetByName('Bookings'), BOOKING_HEADERS_);
      var previous = rows.filter(function (row) { return row.idempotencyKey === input.idempotencyKey; })[0];
      if (previous) {
        if (previous.requestHash !== hash) fail_('CONFLICT','Эта попытка уже использована. Обновите форму.');
        if (previous.status === 'cancelled') fail_('BOOKING_CANCELLED','Эта заявка отменена. Создайте новую заявку.');
        return {repeated:true,id:previous.id,status:previous.status,emailStatus:previous.emailStatus || 'pending'};
      }
      var day = summary_(book, clean.branchId, clean.date, rows);
      if (!day.available) fail_('DAY_FULL', day.message, day);
      var row = Object.assign({}, clean, {
        id:Utilities.getUuid(),status:'pending',createdAt:new Date().toISOString(),
        idempotencyKey:input.idempotencyKey,requestHash:hash,emailStatus:'pending'
      });
      book.getSheetByName('Bookings').appendRow(BOOKING_HEADERS_.map(function (key) { return safeCell_(row[key]); }));
      SpreadsheetApp.flush();
      return {id:row.id,status:'pending',emailStatus:'pending',saved:row};
    });
    if (result.saved) {
      // Never hold the capacity lock during slow external mail calls.
      result.emailStatus = sendAcknowledgments_(result.saved);
      try {
        locked_(function () {
          var sheet = book_().getSheetByName('Bookings');
          var row = records_(sheet, BOOKING_HEADERS_).filter(function (item) { return item.id === result.id; })[0];
          if (row) sheet.getRange(row._row, BOOKING_HEADERS_.indexOf('emailStatus') + 1).setValue(result.emailStatus);
          SpreadsheetApp.flush();
        });
      } catch (_) { /* Booking stays durable even if email-state update is unavailable. */ }
      delete result.saved;
    }
    result.ok = true;
    result.message = 'Заявка на выбранный день получена. Сотрудник вскоре перезвонит, чтобы согласовать приезд.';
    return result;
  });
}

function adminList(token, branchId, date) {
  return rpc_(function () {
    requireAdmin_(token);
    if (branchId) validateBranch_(branchId);
    if (date && !validCalendarDate_(date)) fail_('VALIDATION','Проверьте дату.');
    return locked_(function () {
      var rows = records_(book_().getSheetByName('Bookings'), BOOKING_HEADERS_).filter(function (row) {
        return (!branchId || row.branchId === branchId) && (!date || row.date === date);
      }).sort(function (a,b) { return b.date.localeCompare(a.date) || a.createdAt.localeCompare(b.createdAt); });
      return {ok:true,bookings:rows.slice(0,500).map(adminDto_)};
    });
  });
}

function adminUpdate(token, id, fields) {
  return rpc_(function () {
    requireAdmin_(token);
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(id)) fail_('VALIDATION','Проверьте номер заявки.');
    return locked_(function () {
      var book = book_(); var sheet = book.getSheetByName('Bookings');
      var rows = records_(sheet, BOOKING_HEADERS_);
      var current = rows.filter(function (row) { return row.id === id; })[0];
      if (!current) fail_('NOT_FOUND','Заявка не найдена.');
      var updated = validateEdit_(current, fields);
      var enters = updated.status !== 'cancelled' && (current.status === 'cancelled' || current.date !== updated.date || current.branchId !== updated.branchId);
      if (enters) {
        var day = summary_(book, updated.branchId, updated.date, rows.filter(function (row) { return row.id !== id; }));
        if (!day.available) fail_('DAY_FULL',day.message,day);
      }
      sheet.getRange(current._row,1,1,BOOKING_HEADERS_.length).setValues([BOOKING_HEADERS_.map(function (key) { return safeCell_(updated[key]); })]);
      SpreadsheetApp.flush();
      return {ok:true,booking:adminDto_(updated)};
    });
  });
}

function adminSetCapacity(token, branchId, date, capacity) {
  return rpc_(function () {
    requireAdmin_(token); validateBranch_(branchId);
    if (!validCalendarDate_(date)) fail_('VALIDATION','Проверьте дату.');
    if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 0 || capacity > 8) fail_('VALIDATION','Лимит должен быть целым числом от 0 до 8.');
    return locked_(function () {
      var book = book_(); var sheet = book.getSheetByName('Quotas');
      var existing = records_(sheet,['branchId','date','capacity']).filter(function (row) { return row.branchId === branchId && row.date === date; })[0];
      if (existing) sheet.getRange(existing._row,3).setValue(capacity);
      else sheet.appendRow([branchId,date,capacity]);
      SpreadsheetApp.flush();
      return summary_(book,branchId,date);
    });
  });
}

function rpc_(run) {
  try { return run(); }
  catch (error) {
    var codes = ['VALIDATION','DAY_FULL','CONFLICT','BOOKING_CANCELLED','NOT_FOUND','UNAUTHORIZED','NOT_CONFIGURED','BUSY'];
    if (error && codes.indexOf(error.code) !== -1) return Object.assign({},error.details || {},{ok:false,code:error.code,message:error.message});
    return {ok:false,code:'UNAVAILABLE',message:'Сервис временно недоступен. Попробуйте позже или позвоните нам.'};
  }
}
function fail_(code,message,details) { var error = new Error(message); error.code=code; error.details=details; throw error; }
function locked_(run) {
  var lock=LockService.getScriptLock();
  try { lock.waitLock(15000); } catch (_) { fail_('BUSY','Сервис занят. Повторите попытку через несколько секунд.'); }
  try { return run(); } finally { lock.releaseLock(); }
}
function ensureSheet_(book,name,headers) {
  var sheet=book.getSheetByName(name) || book.insertSheet(name);
  if (!sheet.getLastRow()) sheet.appendRow(headers);
  sheet.getRange(1,1,sheet.getMaxRows(),headers.length).setNumberFormat('@');
  sheet.setFrozenRows(1);
  return sheet;
}
function book_() {
  var id=PropertiesService.getScriptProperties().getProperty('BOOKING_SHEET_ID');
  if (!id) fail_('NOT_CONFIGURED','Онлайн-запись пока не настроена. Позвоните нам.');
  return SpreadsheetApp.openById(id);
}
function safeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return value;
  return /^[=+@\-'\t\r\n]/.test(value) ? "'"+value : value;
}
function readCell_(value) {
  if (typeof value !== 'string') return value;
  return /^'[=+@\-'\t\r\n]/.test(value) ? value.slice(1) : value;
}
function records_(sheet,headers) {
  if (!sheet || sheet.getLastRow()<2) return [];
  return sheet.getRange(2,1,sheet.getLastRow()-1,headers.length).getValues().map(function (values,index) {
    var row={_row:index+2}; headers.forEach(function (key,i) {
      var value=readCell_(values[i]);
      if (value instanceof Date) value=key==='date' ? Utilities.formatDate(value,'Europe/Moscow','yyyy-MM-dd') : value.toISOString();
      row[key]=value;
    }); return row;
  });
}
function branch_(id) { return BRANCHES_.filter(function (item) { return item.id===id; })[0]; }
function service_(id) { return SERVICES_.filter(function (item) { return item.id===id; })[0]; }
function validateBranch_(id) { if (!branch_(id)) fail_('VALIDATION','Выберите филиал.'); }
function validCalendarDate_(date) {
  if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  var parsed=new Date(date+'T00:00:00Z');
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10)===date;
}
function dateRange_() {
  var min=Utilities.formatDate(new Date(),'Europe/Moscow','yyyy-MM-dd');
  var end=new Date(min+'T00:00:00Z'); end.setUTCDate(end.getUTCDate()+29);
  return {minDate:min,maxDate:end.toISOString().slice(0,10)};
}
function validatePublicDate_(date) {
  var range=dateRange_();
  if (!validCalendarDate_(date) || date<range.minDate || date>range.maxDate) fail_('VALIDATION','Выберите день в ближайшие 30 дней.');
}
function phone_(value) {
  if (typeof value!=='string' || value.length>40 || !/^[+\d\s()\-]+$/.test(value)) fail_('VALIDATION','Проверьте телефон.');
  var digits=value.replace(/\D/g,'');
  if (digits.length===10) digits='7'+digits;
  if (digits.length===11 && digits.charAt(0)==='8') digits='7'+digits.slice(1);
  if (!/^[1-9]\d{9,14}$/.test(digits)) fail_('VALIDATION','Проверьте телефон.');
  return '+'+digits;
}
function text_(value,min,max,label) {
  if (typeof value!=='string') fail_('VALIDATION','Проверьте поле «'+label+'».');
  var clean=value.trim();
  if (clean.length<min || clean.length>max) fail_('VALIDATION','Проверьте поле «'+label+'».');
  return clean;
}
function email_(value) {
  var clean=text_(value,3,254,'Электронная почта');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) fail_('VALIDATION','Проверьте электронную почту.');
  return clean;
}
function validateBooking_(input) {
  if (!input || typeof input!=='object' || Array.isArray(input)) fail_('VALIDATION','Проверьте данные формы.');
  validateBranch_(input.branchId); validatePublicDate_(input.date);
  if (!service_(input.service)) fail_('VALIDATION','Выберите услугу.');
  if (input.consent!==true) fail_('VALIDATION','Необходимо согласие на обработку контактных данных.');
  if (typeof input.idempotencyKey!=='string' || !/^[A-Za-z0-9_-]{16,100}$/.test(input.idempotencyKey)) fail_('VALIDATION','Обновите страницу и повторите попытку.');
  return {
    branchId:input.branchId,date:input.date,customerName:text_(input.customerName,2,100,'Имя'),
    phone:phone_(input.phone),carBrand:text_(input.carBrand,2,80,'Марка автомобиля'),email:email_(input.email),
    service:input.service,comment:input.comment==null ? '' : text_(input.comment,0,1000,'Комментарий')
  };
}
function validateEdit_(current,fields) {
  if (!fields || typeof fields!=='object' || Array.isArray(fields) || !Object.keys(fields).length) fail_('VALIDATION','Укажите поля для изменения.');
  var allowed=['branchId','date','customerName','phone','carBrand','email','service','comment','status'];
  if (Object.keys(fields).some(function (key) { return allowed.indexOf(key)===-1; })) fail_('VALIDATION','Переданы неподдерживаемые поля.');
  var row=Object.assign({},current);
  Object.keys(fields).forEach(function (key) {
    var value=fields[key];
    if (key==='branchId') { validateBranch_(value); row[key]=value; }
    else if (key==='date') { if (value!==current.date) validatePublicDate_(value); row[key]=value; }
    else if (key==='phone') row[key]=phone_(value);
    else if (key==='email') row[key]=email_(value);
    else if (key==='customerName') row[key]=text_(value,2,100,'Имя');
    else if (key==='carBrand') row[key]=text_(value,2,80,'Марка автомобиля');
    else if (key==='comment') row[key]=value==null ? '' : text_(value,0,1000,'Комментарий');
    else if (key==='service') { if (!service_(value)) fail_('VALIDATION','Выберите услугу.'); row[key]=value; }
    else if (key==='status') { if (['pending','confirmed','cancelled'].indexOf(value)===-1) fail_('VALIDATION','Проверьте статус.'); row[key]=value; }
  });
  return row;
}
function summary_(book,branchId,date,rows) {
  var quotas=records_(book.getSheetByName('Quotas'),['branchId','date','capacity']);
  var quota=quotas.filter(function (item) { return item.branchId===branchId && item.date===date; })[0];
  var capacity=quota ? Math.max(0,Math.min(8,Number(quota.capacity))) : 8;
  if (!Number.isInteger(capacity)) capacity=0;
  var booked=(rows || records_(book.getSheetByName('Bookings'),BOOKING_HEADERS_)).filter(function (row) { return row.branchId===branchId && row.date===date && row.status!=='cancelled'; }).length;
  var remaining=Math.max(0,capacity-booked); var range=dateRange_();
  return {ok:true,branchId:branchId,date:date,capacity:capacity,booked:booked,remaining:remaining,available:remaining>0,busy:remaining===0,
    message:remaining>0 ? 'Осталось мест: '+remaining+'. Сотрудник вскоре перезвонит.' : capacity===0 ? 'Онлайн-запись на этот день закрыта. Выберите другую дату или позвоните нам.' : 'Вероятно, это загруженный день. Все места онлайн-записи заняты. Выберите другую дату или позвоните нам.',
    minDate:range.minDate,maxDate:range.maxDate,timezone:'Europe/Moscow'};
}
function digest_(text) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(function (byte) { return ('0'+((byte+256)%256).toString(16)).slice(-2); }).join(''); }
function requireAdmin_(token) {
  var configured=PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  if (!configured || typeof token!=='string' || !token || token.length>2048) fail_('UNAUTHORIZED','Неверный ключ сотрудника.');
  var a=digest_(configured),b=digest_(token),difference=0;
  for (var i=0;i<a.length;i++) difference |= a.charCodeAt(i)^b.charCodeAt(i);
  if (difference!==0) fail_('UNAUTHORIZED','Неверный ключ сотрудника.');
}
function adminDto_(row) {
  var dto={}; ['id','branchId','date','customerName','phone','carBrand','email','service','comment','status','createdAt','emailStatus'].forEach(function (key) { dto[key]=row[key]; }); return dto;
}
function sendAcknowledgments_(row) {
  var branch=branch_(row.branchId),service=service_(row.service);
  var notify=PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') || 'rooo.rol@inbox.ru';
  var details='Филиал: '+branch.name+'\nАдрес: '+branch.address+'\nЖелаемый день: '+row.date.split('-').reverse().join('.')+'\nУслуга: '+service.name+'\nАвтомобиль: '+row.carBrand+'\nНомер заявки: '+row.id;
  var mails=[
    {to:row.email,subject:'Заявка получена — Супер шиномонтаж 24',body:row.customerName+', ваша заявка получена.\n\n'+details+'\n\nСотрудник вскоре перезвонит по номеру '+row.phone+', чтобы согласовать приезд. Точное время ещё не согласовано.\nОтмена или изменение заявки по телефону: '+PHONE_+'.'},
    {to:notify,subject:'Новая заявка: '+branch.name+', '+row.date,body:details+'\nКлиент: '+row.customerName+'\nТелефон: '+row.phone+'\nEmail: '+row.email+'\nКомментарий: '+(row.comment || '—')+'\n\nПерезвоните клиенту, чтобы согласовать приезд.'}
  ];
  var sent=0;
  mails.forEach(function (mail) {
    try { if (MailApp.getRemainingDailyQuota()>0) { mail.name='Супер шиномонтаж 24'; MailApp.sendEmail(mail); sent++; } } catch (_) { /* Saved booking is independent of mail quotas or delivery failure. */ }
  });
  return sent===2 ? 'sent' : sent===1 ? 'partial' : 'failed';
}
