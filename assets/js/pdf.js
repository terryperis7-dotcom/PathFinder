/* ============================================================
   PDF exports
   ------------------------------------------------------------
   Every export in the app used to be a CSV: a good format for a spreadsheet and
   a bad one for anything a person has to read, sign, hand to a guardian, or file.
   PathFinder exports are now documents.

   There is no PDF library here, and there is not going to be one: a 300 KB
   renderer that has to be kept in step with the reader's browser is a poor trade
   for a page of tables. What a browser already has is a print engine that writes
   PDF, with the fonts and the layout the reader actually sees. So an export
   builds a clean, self-contained print page and hands it to that engine. The
   result is a real PDF, in the reader's own paper size, with the export's own
   name in its metadata.

   Layout follows the content, which is the point of doing it this way:
     · `kpis`   — the numbers first, as a row of figures, for a summary
     · `table`  — a ruled table with a repeated header, for a ledger
     · `rows`   — label/value pairs, for one record (a session, a profile)
     · `text`   — prose with headings, for a report
     · `sign`   — a signature block, for anything somebody has to sign
   ============================================================ */
const PF_PDF_CSS = `
  @page { size: A4; margin: 16mm 14mm 18mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body {
    font-family: -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #151b18; font-size: 10.5pt; line-height: 1.45;
  }
  .pf-doc { max-width: 182mm; margin: 0 auto; }
  .pf-head { display: flex; align-items: flex-start; gap: 12px; border-bottom: 2px solid #0e7357; padding-bottom: 8px; }
  .pf-logo { width: 34px; height: 34px; border-radius: 10px; background: #0e7357; color: #fff;
    display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 15pt; flex: 0 0 34px; }
  .pf-head-t { flex: 1; min-width: 0; }
  .pf-head-t h1 { margin: 0; font-size: 15pt; letter-spacing: -0.01em; }
  .pf-head-t p { margin: 2px 0 0; font-size: 9pt; color: #5b6a63; }
  .pf-stamp { text-align: right; font-size: 8.5pt; color: #5b6a63; white-space: nowrap; }
  .pf-stamp b { display: block; color: #151b18; font-size: 9.5pt; }
  h2.pf-h { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.06em; color: #0e7357;
    margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #e2e1d9; }
  .pf-kpis { display: flex; gap: 6px; flex-wrap: wrap; margin: 10px 0 4px; }
  .pf-kpi { flex: 1 1 30%; border: 1px solid #e2e1d9; border-radius: 6px; padding: 7px 9px; }
  .pf-kpi b { display: block; font-size: 14pt; line-height: 1.1; }
  .pf-kpi span { display: block; font-size: 8pt; color: #5b6a63; text-transform: uppercase; letter-spacing: 0.05em; }
  .pf-kpi small { display: block; font-size: 8pt; color: #5b6a63; margin-top: 2px; }
  table.pf-t { width: 100%; border-collapse: collapse; font-size: 9pt; }
  table.pf-t thead th { text-align: left; background: #f0f4f1; border-bottom: 1.5px solid #0e7357;
    padding: 5px 6px; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.04em; color: #0e3a2c; }
  table.pf-t tbody td { border-bottom: 0.5px solid #e2e1d9; padding: 5px 6px; vertical-align: top; }
  table.pf-t tbody tr:nth-child(even) td { background: #fafbf9; }
  table.pf-t td.num, table.pf-t th.num { text-align: right; font-variant-numeric: tabular-nums; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .pf-rows { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  .pf-rows th { text-align: left; width: 38%; color: #5b6a63; font-weight: 600; padding: 4px 0; vertical-align: top; }
  .pf-rows td { padding: 4px 0; border-bottom: 0.5px dotted #d8d7cf; }
  .pf-note { margin-top: 12px; border-left: 3px solid #0e7357; background: #f4f7f4; padding: 7px 10px;
    font-size: 9pt; color: #33443c; }
  .pf-sign { margin-top: 22px; display: flex; gap: 24px; }
  .pf-sign div { flex: 1; border-top: 1px solid #151b18; padding-top: 4px; font-size: 8.5pt; color: #5b6a63; }
  .pf-foot { margin-top: 16px; border-top: 1px solid #e2e1d9; padding-top: 6px;
    font-size: 7.5pt; color: #5b6a63; display: flex; justify-content: space-between; gap: 10px; }
  .pf-empty { border: 1px dashed #c9c8bf; border-radius: 6px; padding: 14px; text-align: center; color: #5b6a63; }
  .pf-chip { display: inline-block; border: 1px solid #cfe0d6; background: #eef5f0; color: #0e3a2c;
    border-radius: 99px; padding: 1px 7px; font-size: 8pt; font-weight: 700; }
  .pf-cards { display: flex; flex-wrap: wrap; gap: 6px; }
  .pf-card { flex: 1 1 30%; border: 1px solid #e2e1d9; border-radius: 6px; padding: 7px 9px; font-size: 9pt; }
  .pf-card b { display: block; }
  @media screen {
    body { background: #f6f5f1; padding: 16px 0; }
    .pf-doc { background: #fff; padding: 18mm 16mm 20mm; box-shadow: 0 10px 40px -20px rgba(0,0,0,.4); border-radius: 4px; }
  }
`;
function pfPDEsc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function pfPDFMeta() {
  const who = (SESSION && SESSION.name) || "PathFinder";
  return { who, when: new Date().toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" }) };
}
/* sections: [{type:"kpis",items:[{value,label,note}]},
              {type:"table",head:[],rows:[[]],align:["num"]},
              {type:"rows",items:[[label,value]]},
              {type:"text",heading,body:[paragraphs]},
              {type:"cards",items:[{title,lines:[]}]},
              {type:"sign",labels:[]}]
   Returns the document HTML so it can also be printed in place. */
function pfPDFDoc(opts) {
  const o = opts || {};
  const m = pfPDFMeta();
  const body = (o.sections || [])
    .map((sec) => {
      if (!sec || !sec.type) return "";
      if (sec.type === "kpis")
        return `<div class="pf-kpis">${(sec.items || [])
          .map(
            (k) =>
              `<div class="pf-kpi"><b>${pfPDEsc(k.value)}</b><span>${pfPDEsc(k.label)}</span>${
                k.note ? `<small>${pfPDEsc(k.note)}</small>` : ""
              }</div>`
          )
          .join("")}</div>`;
      if (sec.type === "table")
        return `${sec.heading ? `<h2 class="pf-h">${pfPDEsc(sec.heading)}</h2>` : ""}
          ${
            (sec.rows || []).length
              ? `<table class="pf-t"><thead><tr>${(sec.head || [])
                  .map((h, i) => `<th class="${(sec.align || [])[i] === "num" ? "num" : ""}">${pfPDEsc(h)}</th>`)
                  .join("")}</tr></thead><tbody>${sec.rows
                  .map(
                    (r) =>
                      `<tr>${r
                        .map((c, i) => `<td class="${(sec.align || [])[i] === "num" ? "num" : ""}">${pfPDEsc(c)}</td>`)
                        .join("")}</tr>`
                  )
                  .join("")}</tbody></table>`
              : `<div class="pf-empty">${pfPDEsc(sec.empty || "No rows in this range.")}</div>`
          }`;
      if (sec.type === "rows")
        return `${sec.heading ? `<h2 class="pf-h">${pfPDEsc(sec.heading)}</h2>` : ""}
          <table class="pf-rows"><tbody>${(sec.items || [])
            .map((p) => `<tr><th>${pfPDEsc(p[0])}</th><td>${pfPDEsc(p[1])}</td></tr>`)
            .join("")}</tbody></table>`;
      if (sec.type === "cards")
        return `${sec.heading ? `<h2 class="pf-h">${pfPDEsc(sec.heading)}</h2>` : ""}
          <div class="pf-cards">${(sec.items || [])
            .map(
              (c) =>
                `<div class="pf-card"><b>${pfPDEsc(c.title)}</b>${(c.lines || [])
                  .map((l) => `<span>${pfPDEsc(l)}</span><br>`)
                  .join("")}</div>`
            )
            .join("")}</div>`;
      if (sec.type === "text")
        return `${sec.heading ? `<h2 class="pf-h">${pfPDEsc(sec.heading)}</h2>` : ""}${(sec.body || [])
          .map((p) => `<p style="margin:0 0 6px">${pfPDEsc(p)}</p>`)
          .join("")}`;
      if (sec.type === "sign")
        return `<div class="pf-sign">${(sec.labels || ["Signature", "Date"])
          .map((l) => `<div>${pfPDEsc(l)}</div>`)
          .join("")}</div>`;
      return "";
    })
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>${pfPDEsc(o.title || "PathFinder export")}</title>
    <style>${PF_PDF_CSS}</style></head><body>
    <div class="pf-doc">
      <div class="pf-head">
        <div class="pf-logo">P</div>
        <div class="pf-head-t"><h1>${pfPDEsc(o.title || "PathFinder export")}</h1>
          <p>${pfPDEsc(o.subtitle || "PathFinder Kenya")}</p></div>
        <div class="pf-stamp"><b>${pfPDEsc(m.who)}</b>${pfPDEsc(m.when)}<br>${pfPDEsc(o.ref || "PF-" + Date.now().toString(36).toUpperCase())}</div>
      </div>
      ${o.chips && o.chips.length ? `<div style="margin:8px 0 0">${o.chips.map((c) => `<span class="pf-chip">${pfPDEsc(c)}</span>`).join(" ")}</div>` : ""}
      ${body}
      ${o.note ? `<div class="pf-note">${pfPDEsc(o.note)}</div>` : ""}
      ${o.sign ? `<div class="pf-sign"><div>Signature</div><div>Date</div></div>` : ""}
      <div class="pf-foot"><span>PathFinder Kenya · pathfinder · generated on this device</span><span>Page 1</span></div>
    </div>
    <script>window.addEventListener("load",function(){setTimeout(function(){window.print()},120)});</script>
  </body></html>`;
}
/* Opens the print page. A blocked popup is not a silent failure: the caller is
   told, and the document is still produced in a new tab when the browser allows
   it a moment later. */
function pfExportPDF(opts) {
  const html = pfPDFDoc(opts);
  let w = null;
  try {
    w = window.open("", "_blank");
  } catch (e) {
    w = null;
  }
  if (!w) {
    toast("Allow pop-ups for this site to open the PDF, then try again", "i-info");
    return false;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  toast((opts && opts.done) || "PDF ready — choose “Save as PDF” in the print dialog", "i-download");
  return true;
}
/* The old call sites pass a CSV grid: [[h1,h2],[r1c1,r1c2],...]. Keeping this
   adapter means a screen can move to PDF without re-deriving its data. */
function pfExportGrid(title, grid, opts) {
  const o = opts || {};
  const rows = (grid || []).filter(Boolean);
  if (!rows.length) {
    toast("Nothing to export yet.", "i-info");
    return false;
  }
  const head = Array.isArray(o.head) ? o.head : rows[0].map((_, i) => "Column " + (i + 1));
  const body = Array.isArray(o.head) ? rows : rows.slice(1);
  return pfExportPDF({
    title,
    subtitle: o.subtitle || "Exported from PathFinder · " + ((SESSION && SESSION.name) || "this device"),
    chips: o.chips,
    note: o.note,
    sections: [
      ...(o.kpis ? [{ type: "kpis", items: o.kpis }] : []),
      { type: "table", heading: o.tableHeading || "", head, rows: body, align: o.align, empty: o.empty }
    ],
    done: o.done
  });
}
