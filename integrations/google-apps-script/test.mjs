import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

let held=false,locks=0,quota=1000,throwMail=false,failAppend=false,created=0,assertions=0;
let activeEmail='',effectiveEmail='owner@example.test';
let allScopesGranted=true,mailScopeGranted=true,quotaReads=0;
const authorizationCalls=[];
const properties=new Map(),mails=[],logs=[];
const check=(actual,expected,message)=>{assert.equal(actual,expected,message);assertions++;};
class Range {
  constructor(sheet,row,column,height=1,width=1){Object.assign(this,{sheet,row,column,height,width});}
  getValues(){assert(held,'All sheet reads must hold ScriptLock');return Array.from({length:this.height},(_,r)=>Array.from({length:this.width},(_,c)=>this.sheet.data[this.row+r-1]?.[this.column+c-1]??''));}
  setValues(values){assert(held,'All writes must hold ScriptLock');values.forEach((row,r)=>row.forEach((value,c)=>{this.sheet.data[this.row+r-1]??=[];this.sheet.data[this.row+r-1][this.column+c-1]=value;}));return this;}
  setValue(value){return this.setValues([[value]]);}
  setNumberFormat(){return this;}
}
class Sheet {
  constructor(name){this.name=name;this.data=[];}
  getLastRow(){return this.data.length;}
  getMaxRows(){return 1000;}
  getRange(...args){return new Range(this,...args);}
  appendRow(row){assert(held,'Append must hold ScriptLock');if(failAppend&&this.name==='Bookings')throw Error('fake storage failure');this.data.push([...row]);return this;}
  setFrozenRows(){}
}
class Book {
  constructor(){this.sheets=new Map([['Sheet1',new Sheet('Sheet1')]]);}
  getId(){return 'PRIVATE_SPREADSHEET_ID';}
  getUrl(){return 'https://docs.google.com/spreadsheets/d/PRIVATE_SPREADSHEET_ID/edit';}
  getSheetByName(name){return this.sheets.get(name)||null;}
  insertSheet(name){const sheet=new Sheet(name);this.sheets.set(name,sheet);return sheet;}
  deleteSheet(sheet){this.sheets.delete(sheet.name);}
  setSpreadsheetTimeZone(value){check(value,'Europe/Moscow');}
}
let book;
const scriptProperties={getProperty:key=>properties.get(key)||null,setProperty:(key,value)=>{properties.set(key,value);return scriptProperties;}};
const ctx=vm.createContext({
  console,Date,JSON,Object,Array,Number,String,Math,Error,isNaN,
  PropertiesService:{getScriptProperties:()=>scriptProperties},
  Session:{getActiveUser:()=>({getEmail:()=>activeEmail}),getEffectiveUser:()=>({getEmail:()=>effectiveEmail})},
  ScriptApp:{AuthMode:{FULL:'FULL'},requireAllScopes:mode=>{authorizationCalls.push({method:'all',mode});if(!allScopesGranted)throw Error('authorization_required');},requireScopes:(mode,scopes)=>{authorizationCalls.push({method:'scopes',mode,scopes:[...scopes]});if(!mailScopeGranted)throw Error('mail_authorization_required');}},
  SpreadsheetApp:{create:()=>{assert(held);created++;book=new Book();return book;},openById:id=>{check(id,'PRIVATE_SPREADSHEET_ID');return book;},flush:()=>assert(held)},
  LockService:{getScriptLock:()=>({waitLock:()=>{assert(!held,'No nested locks');held=true;locks++;},releaseLock:()=>{assert(held);held=false;}})},
  Utilities:{getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_algorithm,value)=>[...crypto.createHash('sha256').update(value).digest()].map(v=>v>127?v-256:v),formatDate:(date)=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const get=k=>parts.find(p=>p.type===k).value;return `${get('year')}-${get('month')}-${get('day')}`;}},
  MailApp:{getRemainingDailyQuota:()=>{quotaReads++;return quota;},sendEmail:mail=>{assert(!held,'Mail must happen after releasing capacity lock');if(throwMail)throw Error('fake mail failure');assert(quota>0);quota--;mails.push({...mail});}},
  Logger:{log:message=>logs.push(message)},
  HtmlService:{XFrameOptionsMode:{ALLOWALL:'ALLOWALL'},createTemplateFromFile:name=>{check(name,'Index');const t={evaluate:()=>({setTitle:()=>({setXFrameOptionsMode:mode=>({mode,config:JSON.parse(t.initialConfig)})})})};return t;}}
});
vm.runInContext(fs.readFileSync(new URL('./Code.gs',import.meta.url),'utf8'),ctx);
const day=ctx.dateRange_().minDate;
const day2=(()=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);})();
check(ctx.getAvailability('leninsky',day).code,'NOT_CONFIGURED');
for(const [active,effective] of [['','owner@example.test'],['',''],['visitor@example.test','owner@example.test'],['owner@example.test','']]){
  activeEmail=active;effectiveEmail=effective;
  assert.throws(()=>ctx.initializeBooking(),/только владельцу/);assertions++;
  assert.throws(()=>ctx.authorizeMailAccess(),/только владельцу/);assertions++;
  assert.throws(()=>ctx.inspectMailAccess(),/только владельцу/);assertions++;
  check(authorizationCalls.length,0);check(quotaReads,0);
  check(created,0);check(properties.size,0);check(logs.length,0);check(locks,1); // only the earlier availability check acquired a lock
}
activeEmail='owner@example.test';effectiveEmail='owner@example.test';
allScopesGranted=false;
assert.throws(()=>ctx.initializeBooking(),/authorization_required/);assertions++;
check(created,0);check(properties.size,0);check(logs.length,0);
check(authorizationCalls.at(-1).method,'all');check(authorizationCalls.at(-1).mode,'FULL');
allScopesGranted=true;
check(ctx.initializeBooking(),'https://docs.google.com/spreadsheets/d/PRIVATE_SPREADSHEET_ID/edit');const token=properties.get('ADMIN_TOKEN');
check(created,1);check(book.sheets.size,3);check(token.length>60,true);check(properties.get('NOTIFY_EMAIL'),'rooo.rol@inbox.ru');
ctx.initializeBooking();check(created,1);check(properties.get('ADMIN_TOKEN'),token);check(logs.every(value=>value===book.getUrl()),true);check(mails.length,0);
const page=ctx.doGet({parameter:{branch:'avtovo',service:'balancing',admin:'1'}});check(page.mode,'ALLOWALL');check(page.config.initialBranch,'avtovo');check(page.config.initialService,'balancing');check(page.config.admin,true);check(JSON.stringify(page).includes(token),false);check(JSON.stringify(page).includes(book.getId()),false);
check(ctx.adminList('wrong').code,'UNAUTHORIZED');
function input(branch='leninsky',date=day){return {branchId:branch,date,customerName:'Тестовый клиент',phone:'8 (999) 123-45-67',carBrand:'Toyota',email:'customer@example.test',service:'tire-change',comment:'',consent:true,idempotencyKey:crypto.randomUUID()};}
const saved={};
for(const branch of ['leninsky','veteranov','avtovo']){
  saved[branch]=[];
  for(let i=0;i<8;i++){const body=input(branch);const result=ctx.submitBooking(body);check(result.ok,true);check(result.status,'pending');check(result.emailStatus,'sent');check(JSON.stringify(result).includes('customer@example'),false);saved[branch].push({body,result});}
  const summary=ctx.getAvailability(branch,day);check(summary.booked,8);check(summary.remaining,0);check(summary.available,false);
  const beforeMail=mails.length;
  const rejected=ctx.submitBooking(input(branch));check(rejected.ok,false);check(rejected.code,'DAY_FULL');check(mails.length,beforeMail);
  const replay=ctx.submitBooking(saved[branch][0].body);check(replay.ok,true);check(replay.repeated,true);check(replay.id,saved[branch][0].result.id);check(mails.length,beforeMail);
}
check(ctx.adminList(token).bookings.length,24);
const beforeCount=book.getSheetByName('Bookings').getLastRow(),beforeMail=mails.length;
for(const edit of [{branchId:'bad'},{date:'2026-02-31'},{date:'2000-01-01'},{customerName:''},{carBrand:''},{email:'bad'},{phone:'abc'},{service:'bad'},{consent:false},{idempotencyKey:'short'}])check(ctx.submitBooking({...input(),...edit}).code,'VALIDATION');
check(book.getSheetByName('Bookings').getLastRow(),beforeCount);check(mails.length,beforeMail);
check(ctx.submitBooking({...saved.leninsky[0].body,carBrand:'Audi'}).code,'CONFLICT');
check(ctx.adminSetCapacity(token,'leninsky',day,4).remaining,0);check(ctx.adminList(token,'leninsky',day).bookings.length,8);
const first=saved.leninsky[0].result.id;
check(ctx.adminUpdate(token,first,{status:'confirmed'}).ok,true);
check(ctx.adminUpdate(token,first,{status:'cancelled'}).ok,true);check(ctx.getAvailability('leninsky',day).booked,7);
check(ctx.submitBooking(input('leninsky')).code,'DAY_FULL');
check(ctx.adminSetCapacity(token,'leninsky',day,8).remaining,1);
check(ctx.submitBooking(input('leninsky')).ok,true);
check(ctx.adminUpdate(token,first,{status:'pending'}).code,'DAY_FULL');check(ctx.adminList(token).bookings.find(row=>row.id===first).status,'cancelled');
const mover=saved.leninsky[1].result.id;
check(ctx.adminUpdate(token,mover,{branchId:'veteranov',customerName:'Изменённое имя'}).code,'DAY_FULL');
let unchanged=ctx.adminList(token).bookings.find(row=>row.id===mover);check(unchanged.branchId,'leninsky');check(unchanged.customerName,'Тестовый клиент');
check(ctx.adminUpdate(token,first,{branchId:'veteranov'}).ok,true); // Cancelled move to a full branch is allowed.
check(ctx.adminUpdate(token,saved.veteranov[0].result.id,{status:'cancelled'}).ok,true);
check(ctx.adminUpdate(token,mover,{branchId:'veteranov'}).ok,true);check(ctx.getAvailability('leninsky',day).remaining,1);check(ctx.getAvailability('veteranov',day).remaining,0);
check(ctx.adminUpdate(token,first,{status:'confirmed'}).code,'DAY_FULL');
for(const capacity of [-1,9,1.5,'8',null])check(ctx.adminSetCapacity(token,'avtovo',day2,capacity).code,'VALIDATION');
check(ctx.adminSetCapacity(token,'avtovo',day2,0).available,false);check(ctx.getAvailability('leninsky',day2).remaining,8);
check(ctx.submitBooking(input('avtovo',day2)).code,'DAY_FULL');
const oldHash=ctx.locked_(()=>ctx.records_(book.getSheetByName('Bookings'),ctx.BOOKING_HEADERS_).find(row=>row.id===mover).requestHash);
check(ctx.adminUpdate(token,mover,{customerName:'=IMPORTXML("url")',comment:'=1+1',phone:'+49 1234567890'}).ok,true);
const raw=book.getSheetByName('Bookings').data.find(row=>row[0]===mover);check(raw[ctx.BOOKING_HEADERS_.indexOf('customerName')].startsWith("'="),true);check(raw[ctx.BOOKING_HEADERS_.indexOf('phone')].startsWith("'+"),true);
const edited=ctx.adminList(token).bookings.find(row=>row.id===mover);check(edited.customerName,'=IMPORTXML("url")');check(edited.phone,'+491234567890');check(Object.hasOwn(edited,'requestHash'),false);
check(ctx.locked_(()=>ctx.records_(book.getSheetByName('Bookings'),ctx.BOOKING_HEADERS_).find(row=>row.id===mover).requestHash),oldHash);
const mailBeforeReplay=mails.length;check(ctx.submitBooking(saved.leninsky[1].body).ok,true);check(mails.length,mailBeforeReplay);check(ctx.adminList(token).bookings.find(row=>row.id===mover).branchId,'veteranov');
for(const fields of [{}, {time:'12:00'}, {email:'bad'}, {status:'bad'}, {carBrand:'x'.repeat(81)}])check(ctx.adminUpdate(token,mover,fields).code,'VALIDATION');
quota=1;const partial=ctx.submitBooking(input('leninsky',day2));check(partial.ok,true);check(partial.emailStatus,'partial');check(quota,0);
const failed=ctx.submitBooking(input('leninsky',day2));check(failed.ok,true);check(failed.emailStatus,'failed');check(ctx.getAvailability('leninsky',day2).booked,2);
quota=100;throwMail=true;const thrown=ctx.submitBooking(input('leninsky',day2));check(thrown.ok,true);check(thrown.emailStatus,'failed');throwMail=false;
failAppend=true;const storageFailure=ctx.submitBooking(input('veteranov',day2));check(storageFailure.ok,false);check(storageFailure.code,'UNAVAILABLE');failAppend=false;check(ctx.getAvailability('veteranov',day2).booked,0);
check(held,false);check(locks>80,true);
const beforeConsentMail=mails.length,beforeConsentQuotaReads=quotaReads;
mailScopeGranted=false;
assert.throws(()=>ctx.authorizeMailAccess(),/mail_authorization_required/);assertions++;
check(quotaReads,beforeConsentQuotaReads);check(mails.length,beforeConsentMail);
assert.deepEqual(authorizationCalls.at(-1),{method:'scopes',mode:'FULL',scopes:['https://www.googleapis.com/auth/script.send_mail']});assertions++;
mailScopeGranted=true;
check(ctx.authorizeMailAccess().remainingDailyQuota,quota);check(quotaReads,beforeConsentQuotaReads+1);check(mails.length,beforeConsentMail);
check(logs.at(-1),'MailApp remaining daily recipient quota: '+quota);
check(ctx.inspectMailAccess().ok,true);check(mails.length,beforeConsentMail);
const manifest=JSON.parse(fs.readFileSync(new URL('./appsscript.json',import.meta.url),'utf8'));
assert.deepEqual(manifest.oauthScopes,['https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/script.send_mail']);assertions++;
const publicFunctions=[...fs.readFileSync(new URL('./Code.gs',import.meta.url),'utf8').matchAll(/^function\s+(\w+)\s*\(/gm)].map(match=>match[1]).filter(name=>!name.endsWith('_'));
assert.deepEqual(publicFunctions,['initializeBooking','authorizeMailAccess','inspectMailAccess','doGet','getAvailability','submitBooking','adminList','adminUpdate','adminSetCapacity']);assertions++;
console.log(`${assertions} assertions passed: 8/day/branch (24 total), lock-protected counts/writes, ninth rejected, idempotency, quota/cancellation/moves/edits, validation, formula escaping, mail quota/failure, setup privacy. All Google services are fakes; no network or real email.`);
