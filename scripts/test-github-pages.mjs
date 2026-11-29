import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const compiled=await build({absWorkingDir:root,entryPoints:["./github-pages/api-client.ts"],bundle:true,write:false,format:"esm",platform:"node",target:"node22"});
const {API_UNAVAILABLE,normalizeApiBase,createApiFetch}=await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));
const origin="https://trap812.github.io",base="/super-shinomontazh/";
assert.equal(normalizeApiBase("https://api.example.test/prefix/"),"https://api.example.test/prefix");
for(const value of ["","http://untrusted.example","javascript:alert(1)","https://u:p@example.test","https://example.test/?key=x","/api"]){assert.equal(normalizeApiBase(value),null);}
assert.equal(normalizeApiBase("http://127.0.0.1:8787/"),"http://127.0.0.1:8787");
assert.equal(normalizeApiBase("http://[::1]:8787"),"http://[::1]:8787");
let calls=[];const native=async(input,init)=>{calls.push({input,init});return new Response('{"ok":true}',{status:200});};
const offline=createApiFetch("",origin,base,native);
for(const url of ["/api/availability?branchId=leninsky&date=2026-12-01","/api/bookings","/api/admin/bookings","/super-shinomontazh/api/admin/days"]){const response=await offline(url,{method:url.endsWith("bookings")?"POST":"GET",body:url.endsWith("bookings")?'{}':undefined});assert.equal(response.status,503);assert.equal((await response.json()).error,API_UNAVAILABLE);}
assert.equal(calls.length,0,"No API or private data is sent while unconfigured");
await offline("https://maps.example.test/api/tile");assert.equal(calls.length,1);assert.equal(calls[0].input,"https://maps.example.test/api/tile");calls=[];
const active=createApiFetch("https://api.example.test/backend/",origin,base,native);
await active("/api/availability?branchId=avtovo&date=2026-12-01");
assert.equal(calls[0].input.url,"https://api.example.test/backend/api/availability?branchId=avtovo&date=2026-12-01");assert.equal(calls[0].input.credentials,"omit");
const data=JSON.stringify({branchId:"veteranov",carBrand:"Kia Rio",customerName:"Проверка"});const controller=new AbortController();
await active("/api/admin/bookings/abc",{method:"PATCH",body:data,headers:{Authorization:"Bearer test-token","Content-Type":"application/json"},credentials:"include",signal:controller.signal});
const forwarded=calls[1].input;assert.equal(forwarded.method,"PATCH");assert.equal(await forwarded.text(),data);assert.equal(forwarded.headers.get("Authorization"),"Bearer test-token");assert.equal(forwarded.credentials,"omit");controller.abort();assert.equal(forwarded.signal.aborted,true);
const aborted=new AbortController();aborted.abort();await assert.rejects(()=>active("/api/bookings",{signal:aborted.signal}),{name:"AbortError"});
const html=await fs.readFile(path.join(root,"docs/index.html"),"utf8");
const jsName=html.match(/assets\/(site\.[0-9a-f]{12}\.js)/)?.[1];
const cssName=html.match(/assets\/(site\.[0-9a-f]{12}\.css)/)?.[1];
assert.ok(jsName,"HTML references fingerprinted JavaScript");assert.ok(cssName,"HTML references fingerprinted CSS");
for(const asset of ["config.js",`assets/${jsName}`,`assets/${cssName}`,"assets/favicon.svg"]){assert.ok(html.includes(base+asset));assert.ok((await fs.stat(path.join(root,"docs",asset))).isFile());}
assert.ok(html.indexOf("config.js")<html.indexOf(`assets/${jsName}`));await fs.access(path.join(root,"docs/.nojekyll"));
for(const name of [jsName,cssName]){const content=await fs.readFile(path.join(root,"docs/assets",name));const hash=createHash("sha256").update(content).digest("hex").slice(0,12);assert.ok(name.includes(`.${hash}.`),`${name} matches its content hash`);}
assert.ok(!html.includes("assets/site.js")&&!html.includes("assets/site.css"));
const bundle=await fs.readFile(path.join(root,"docs/assets",jsName),"utf8");
assert.ok(!bundle.includes('src:"/photos/'));assert.ok(!bundle.includes('src:"/logo.png"'));assert.ok(bundle.includes(base+"assets/photos/"));
assert.ok(bundle.includes("API_NOT_CONFIGURED"));assert.ok(!bundle.includes("in-memory demo"));
console.log("GitHub Pages checks passed: honest 503 without API; HTTPS/loopback validation; native passthrough; JSON/auth/query forwarding; credentials omitted; abort propagation; assets/base path.");
