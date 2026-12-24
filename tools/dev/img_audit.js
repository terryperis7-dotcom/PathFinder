/* Every image the site asks for, and whether it is there.
   Reads HTML and JS for src= / url() / image paths, resolves them against the
   file that references them, and reports anything missing. */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (["node_modules", ".git", "previews", "uploads"].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|js|css|json)$/.test(e.name)) files.push(p);
  }
})(ROOT);
const refs = new Map();
const add = (from, ref) => {
  if (/^(https?:|data:|blob:|#|\/\/)/.test(ref)) return;
  /* a template literal is resolved at runtime against the page root, not
     against the file that writes it */
  if (ref.indexOf("${") >= 0) return;
  const clean = ref.split("?")[0].split("#")[0];
  if (!clean) return;
  /* a bare extension is a generated filename, and the tests invent files that
     are meant to be uploaded by a person */
  if (/^[^/\\]*\.(jpg|jpeg|png|webp|gif|svg)$/i.test(clean) && clean.split(".")[0].length < 3) return;
  /* an image literal in a .js file is a site-root path (the page prefixes it
     with PF_ROOT), so root first, then the file's own folder */
  const candidates = clean.startsWith("/")
    ? [path.join(ROOT, clean)]
    : [path.join(ROOT, clean), path.resolve(path.dirname(from), clean)];
  const abs = candidates.find((c) => fs.existsSync(c)) || candidates[0];
  if (!/\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(abs)) return;
  if (!refs.has(abs)) refs.set(abs, new Set());
  refs.get(abs).add(path.relative(ROOT, from));
};
for (const f of files) {
  if (/[\\/]tests[\\/]/.test(f)) continue;
  const s = fs.readFileSync(f, "utf8");
  for (const m of s.matchAll(/(?:src|href)="([^"]+\.(?:png|jpe?g|webp|gif|svg|avif|ico))"/gi)) add(f, m[1]);
  for (const m of s.matchAll(/['"`]((?:\.\.?\/)?[\w@./-]*\.(?:png|jpe?g|webp|gif|svg|avif))['"`]/gi)) add(f, m[1]);
  for (const m of s.matchAll(/url\((['"]?)([^)'"]+\.(?:png|jpe?g|webp|gif|svg))\1\)/gi)) add(f, m[2]);
  for (const m of s.matchAll(/\+\s*["']([\w./-]+\.(?:png|jpe?g|webp|gif|svg))["']/gi)) add(f, m[1]);
}
const missing = [];
for (const [abs, from] of refs) if (!fs.existsSync(abs)) missing.push({ want: path.relative(ROOT, abs), from: [...from].slice(0, 3) });
const have = [];
(function walkImg(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (["node_modules", ".git"].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walkImg(p);
    else if (/\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(e.name)) have.push(p);
  }
})(path.join(ROOT, "assets"));
const unused = have.filter((p) => !refs.has(p)).map((p) => path.relative(ROOT, p));
console.log("referenced:", refs.size, "| on disk under assets/:", have.length);
console.log(missing.length ? "MISSING:\n" + missing.map((m) => "  " + m.want + "  ← " + m.from.join(", ")).join("\n") : "MISSING: none");
console.log(unused.length ? "UNREFERENCED:\n" + unused.map((u) => "  " + u).join("\n") : "UNREFERENCED: none");
