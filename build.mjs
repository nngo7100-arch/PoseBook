import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Script } from "node:vm";
import { createServer } from "node:http";
import assert from "node:assert/strict";
const read = (f) => readFileSync(f, "utf8");
const cfg = JSON.parse(read("studio.json"));
cfg.catalogMode = process.env.CF_PAGES==="1";
const pages = process.env.CF_PAGES === "1";
if (pages) cfg.origin = "https://posebook-studio.pages.dev";
const files = ["index.html", "gallery.js", "admin.js", "style.css"];
const html = read("index.html");
for (const f of files.slice(1)) assert(html.includes("/" + f), f);
for (const f of ["gallery.js", "admin.js", "Code.gs", "Drop.gs"])
  new Script(read(f), { filename: f });
new Script(read("upload.html").split("<script>")[1].split("</script>")[0],{filename:"upload.html"});
assert.match(cfg.folder, /^[\w-]{10,}$/);
assert.match(
  cfg.webApp,
  /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/,
);
assert.equal(new URL(cfg.origin).origin, cfg.origin);
assert.equal(JSON.parse(read("vercel.json")).outputDirectory, "dist");
for (const id of ["manage", "entryForm", "studio", "files", "folder"])
  assert.match(html, new RegExp('id=["\x27]?' + id + '["\x27\\s>]'));
console.log("Source and configuration checks passed.");
if (!process.argv.includes("--check")) {
  mkdirSync("dist", { recursive: true });
  for (const file of files) writeFileSync("dist/" + file, read(file));
  const version=(process.env.CF_PAGES_COMMIT_SHA||process.env.VERCEL_GIT_COMMIT_SHA||'local').slice(0,12)
  let entry=html.replace(/\/(admin\.js|gallery\.js|style\.css|config\.js)"/g,'/$1?v='+version+'"')
  if (!pages) entry=entry.replaceAll('href="/upload', 'href="https://posebook-studio.pages.dev/upload')
  writeFileSync("dist/index.html",entry)
  if (pages) {
    writeFileSync("dist/upload.html",read("upload.html"));
    writeFileSync("dist/_worker.js", read("pages-worker.mjs"));
    writeFileSync("dist/_headers", "/*\n" + JSON.parse(read("vercel.json")).headers[0].headers
      .map(({key,value}) => "  " + key + ": " + value).join("\n") + "\n");
  }
  writeFileSync(
    "dist/config.js",
    "window.poseConfig = location.origin === " +
      JSON.stringify(cfg.origin) +
      " ? " +
      JSON.stringify(cfg) +
      ' : {folder:"",webApp:""};',
  );
  console.log("Built dist/");
}
if (process.argv.includes("--serve")) {
  const types = { html: "text/html", css: "text/css", js: "text/javascript" };
  createServer((req, res) => {
    const path = req.url.split("?")[0],
      file = path === "/upload" ? "upload.html" : path === "/" ? "index.html" : path.slice(1);
    if (![...files, "config.js", ...(pages ? ["upload.html"] : [])].includes(file)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      types[file.split(".").pop()] + "; charset=utf-8",
    );
    res.end(read("dist/" + file));
  }).listen(4173, "127.0.0.1", () => console.log("http://127.0.0.1:4173"));
}
