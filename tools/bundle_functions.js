#!/usr/bin/env node
/* Generates one self-contained file per edge function.
 *
 * Why this exists
 * ---------------
 * Every function here is written across `_shared/` — one copy of the Daraja
 * rules, one Supabase client, one JSON helper — because three copies of a
 * payment rule is worse than one. The CLI bundles those imports for you, so a
 * `supabase functions deploy` is always correct.
 *
 * The Supabase dashboard's editor, however, has no idea what `../_shared/` is.
 * Paste `index.ts` into it and the function fails at *boot*: no handler, no log
 * of its own, one bare `502` in the request log. That is the failure this script
 * removes — it writes a single file with the shared code already inside it, so
 * the same file works whether it is deployed by the CLI or pasted by hand.
 *
 * Output: supabase/functions/_bundled/<name>.ts
 *
 * A folder beginning with `_` is not a function as far as the CLI is concerned
 * (that is why `_shared` is ignored too), so these copies can never be deployed
 * by accident or mistaken for a sixth function.
 *
 * Run:  npm run build:functions
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FN = path.join(ROOT, "supabase/functions");
const OUT = path.join(FN, "_bundled");

/* which functions get a bundled copy. Both of these get deployed from a single
   file when the CLI is not to hand: the money path, which has to work on the
   first attempt on somebody else's phone, and the video token, which is the
   other function the dashboard has to be able to rebuild by hand. */
const NAMES = ["pay", "agora-token"];

const SHARED_IMPORT = /^import\s+(?:type\s+)?\{[^}]*\}\s+from\s+"\.\.\/_shared\/([\w.-]+\.ts)";\s*$/gm;
const ANY_IMPORT = /^import[\s\S]*?from\s+"[^"]+";\s*$/gm;

function stripExports(src) {
  return src
    .replace(/^export\s+(?=(?:type|interface|const|let|var|function|async|class|enum)\b)/gm, "")
    .replace(/^export\s*\{[^}]*\};\s*$/gm, "")
    .replace(/^export\s+default\s+/gm, "");
}

function thirdPartyImports(src) {
  const out = [];
  const re = new RegExp(ANY_IMPORT.source, "gm");
  let m;
  while ((m = re.exec(src))) {
    if (!/from\s+"\.\.\/_shared\//.test(m[0])) out.push(m[0].trim());
  }
  return out;
}

function bundle(name) {
  const index = fs.readFileSync(path.join(FN, name, "index.ts"), "utf8");
  const used = [];
  let head = index;
  let m;
  SHARED_IMPORT.lastIndex = 0;
  while ((m = SHARED_IMPORT.exec(index))) used.push(m[1]);

  /* what the entry file needs beyond the shared code */
  const externals = thirdPartyImports(index);
  /* every import is hoisted into one block above the shared bodies, so the entry
     file must give up its own copies too — otherwise `npm:agora-token` appears
     twice in the same module scope and the file will not parse */
  head = head.replace(SHARED_IMPORT, "").replace(ANY_IMPORT, "");

  const bodies = [];
  for (const file of [...new Set(used)]) {
    const src = fs.readFileSync(path.join(FN, "_shared", file), "utf8");
    thirdPartyImports(src).forEach((imp) => externals.push(imp));
    /* an inlined module keeps its comments — they are the reason the code reads */
    bodies.push("/* ======== from _shared/" + file + " ======== */\n" + stripExports(src.replace(ANY_IMPORT, "")).trim());
  }

  const importBlock = [...new Set(externals)].join("\n");
  const banner = `/* GENERATED FILE — do not edit.
 *
 * \`${name}\` with everything it needs already inside it, so it can be deployed
 * with the CLI *or* pasted into the Supabase dashboard editor without losing
 * \`../_shared/\`. Regenerate with:  npm run build:functions
 *
 * The readable source is supabase/functions/${name}/index.ts plus
 * supabase/functions/_shared/*.ts — change those, not this.
 */
`;
  return [banner, importBlock, bodies.join("\n\n"), head.trim()].filter(Boolean).join("\n\n") + "\n";
}

function main() {
  const check = process.argv.includes("--check");
  fs.mkdirSync(OUT, { recursive: true });
  const written = [];
  let stale = 0;
  for (const name of NAMES) {
    const dir = path.join(FN, name);
    if (!fs.existsSync(path.join(dir, "index.ts"))) continue;
    const file = path.join(OUT, name + ".ts");
    const next = bundle(name);
    const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    if (check) {
      if (prev !== next) {
        stale++;
        console.log("stale  " + name + ".ts");
      }
    } else if (prev !== next) {
      fs.writeFileSync(file, next);
      written.push(name);
    }
  }
  if (check) {
    console.log(stale ? `\n${stale} bundled file(s) out of step — run: npm run build:functions` : "bundled copies are in step");
    process.exit(stale ? 1 : 0);
  }
  console.log(written.length ? "wrote " + written.join(", ") : "bundled copies already in step");
}

if (require.main === module) main();
module.exports = { bundle, NAMES };
