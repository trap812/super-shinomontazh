import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const BASE_PATH = "/super-shinomontazh/";
await fs.mkdir(path.join(DOCS, "assets"), { recursive: true });
const adminPath = path.join(ROOT, "app", "admin", "page.tsx");
const bundle = await build({
  absWorkingDir: ROOT, entryPoints: ["./github-pages/entry.tsx"], bundle: true, write: false,
  format: "iife", platform: "browser", target: "es2020", minify: true, jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' }, outfile: "site.js", legalComments: "eof",
  plugins: [{ name: "github-pages-home-link", setup(builder) {
    builder.onLoad({ filter: /app[\\/]admin[\\/]page\.tsx$/ }, async args => {
      if (path.resolve(args.path) !== adminPath) return;
      return { contents: (await fs.readFile(args.path, "utf8")).replaceAll('href="/"', `href="${BASE_PATH}"`), loader: "tsx" };
    });
  } }],
});
let js = bundle.outputFiles.find(file => file.path.endsWith(".js"))?.text;
if (!js) throw new Error("JavaScript bundle missing");
const cssWidget = bundle.outputFiles.find(file => file.path.endsWith(".css"))?.text ?? "";
const assets = ["logo.png", "favicon.svg", ...(await fs.readdir(path.join(ROOT, "public", "photos"))).map(name => "photos/" + name)];
let assetCount = 0;
for (const asset of assets) {
  if (!js.includes("/" + asset) && asset !== "favicon.svg") continue;
  const output = path.join(DOCS, "assets", asset);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.copyFile(path.join(ROOT, "public", asset), output);
  js = js.replaceAll("/" + asset, BASE_PATH + "assets/" + asset);
  assetCount++;
}
const globals = (await fs.readFile(path.join(ROOT, "app", "globals.css"), "utf8")).replace(/@import[^;]+;/g, "");
const shellCss = `.pages-staff-link{text-align:center;padding:22px;background:#f1f7fc;color:#6b8ba4;font:14px Arial,sans-serif}.pages-staff-link a{text-decoration:underline;text-underline-offset:4px}.pages-booking-notice{background:#edf5fb;border:1px solid #c9deef;border-radius:9px;padding:18px;margin:0 0 25px;color:#315a79}.pages-booking-notice strong{font-size:16px;font-weight:600;line-height:1.5}.pages-booking-notice p{font-size:14px;line-height:1.65;margin:10px 0 14px}.pages-booking-notice a{font-size:14px;font-weight:600;text-decoration:underline;text-underline-offset:4px}.pages-admin-return{max-width:1200px;padding:20px 24px 0;margin:0 auto;font:14px Arial,sans-serif;color:#527c9b}.pages-admin-return>a{text-decoration:underline;text-underline-offset:4px}.pages-admin-return p{background:#edf5fb;line-height:1.65;padding:16px;border-radius:8px}`;
const css = globals + "\n" + cssWidget + "\n" + shellCss;
const fingerprint = content => createHash("sha256").update(content).digest("hex").slice(0, 12);
const jsName = `site.${fingerprint(js)}.js`;
const cssName = `site.${fingerprint(css)}.css`;
await fs.writeFile(path.join(DOCS, "assets", jsName), js);
await fs.writeFile(path.join(DOCS, "assets", cssName), css);
const configPath = path.join(DOCS, "config.js");
try { await fs.access(configPath); } catch {
  await fs.writeFile(configPath, `// Public API address only. Never put keys, passwords, or employee tokens in this file.\n// HTTPS is required, except for localhost/127.0.0.1/[::1] development.\nwindow.SUPER_SHINOMONTAZH_CONFIG = { API_BASE: "", BOOKING_FORM_URL: "" };\n`);
}
const configVersion = fingerprint(await fs.readFile(configPath));
const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Супер шиномонтаж 24: три отделения в Санкт-Петербурге, услуги и цены, адреса и маршруты. Запись по телефону +7 (921) 363-20-25."><title>Супер шиномонтаж 24 — три отделения в Санкт-Петербурге</title><link rel="icon" href="${BASE_PATH}assets/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="${BASE_PATH}assets/${cssName}"><script src="${BASE_PATH}config.js?v=${configVersion}"></script><script defer src="${BASE_PATH}assets/${jsName}"></script></head><body><div id="site-root"></div><noscript>Для просмотра сайта включите JavaScript. Супер шиномонтаж 24: +7 (921) 363-20-25, +7 (909) 578-40-14.</noscript></body></html>\n`;
await fs.writeFile(path.join(DOCS, "index.html"), html);
await fs.writeFile(path.join(DOCS, ".nojekyll"), "");
// Remove only obsolete generated bundles, preserving photos and all unrelated files.
const assetDirectory = path.join(DOCS, "assets");
for (const entry of await fs.readdir(assetDirectory, { withFileTypes: true })) {
  if (entry.isFile() && /^site(?:\.[0-9a-f]{12})?\.(?:js|css)$/.test(entry.name) && entry.name !== jsName && entry.name !== cssName) {
    await fs.unlink(path.join(assetDirectory, entry.name));
  }
}
console.log(`GitHub Pages built: docs/index.html, ${assetCount} image assets, JavaScript ${(Buffer.byteLength(js)/1024).toFixed(0)} KiB. API config preserved; no demo data.`);

