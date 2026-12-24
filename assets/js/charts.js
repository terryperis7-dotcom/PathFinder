/* ============================================================
   Charts — hand-rolled SVG, no libraries, no canvas.
   One job: turn real rows from state into something you can read
   at a glance. Nothing is invented — an empty series draws nothing
   and the caller shows an empty state instead.
   ============================================================ */

const PF_CHART_W = 640,
  PF_CHART_H = 190;

/* pts: [{ label, value, note }]  opt: { max, target, unit, id, colour }
   Returns markup for a responsive area+line chart with a target rule. */
function pfLineChart(pts, opt) {
  opt = opt || {};
  const rows = (pts || []).filter((p) => p && isFinite(p.value));
  if (!rows.length) return "";
  const W = PF_CHART_W,
    H = PF_CHART_H;
  const padL = 40,
    padR = 16,
    padT = 18,
    padB = 30;
  const iw = W - padL - padR,
    ih = H - padT - padB;
  const max = opt.max || Math.max(100, ...rows.map((p) => p.value));
  const unit = opt.unit || "%";
  const uid = "pfg-" + (opt.id || Math.random().toString(36).slice(2, 7));
  const cx = (i) => (rows.length === 1 ? padL + iw / 2 : padL + (i * iw) / (rows.length - 1));
  const cy = (v) => padT + (1 - Math.max(0, Math.min(v, max)) / max) * ih;

  /* a light cubic curve reads better than straight joins on a phone */
  const smooth = (() => {
    if (rows.length < 3) return null;
    let d = `M${cx(0).toFixed(1)} ${cy(rows[0].value).toFixed(1)}`;
    for (let i = 1; i < rows.length; i++) {
      const x0 = cx(i - 1),
        y0 = cy(rows[i - 1].value),
        x1 = cx(i),
        y1 = cy(rows[i].value);
      const mx = (x0 + x1) / 2;
      d += ` C${mx.toFixed(1)} ${y0.toFixed(1)} ${mx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    }
    return d;
  })();
  const line = rows.map((p, i) => (i ? "L" : "M") + cx(i).toFixed(1) + " " + cy(p.value).toFixed(1)).join(" ");
  const area =
    rows.length > 1
      ? `${smooth || line} L${cx(rows.length - 1).toFixed(1)} ${padT + ih} L${cx(0).toFixed(1)} ${padT + ih} Z`
      : "";

  const tickCount = opt.ticks || 4;
  const grid = Array.from({ length: tickCount + 1 }, (_, i) => {
    const v = (max * i) / tickCount,
      y = cy(v);
    return `<line class="gc-grid${i === 0 ? " base" : ""}" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>
      <text class="gc-ax" x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${Math.round(v)}${i === tickCount || i === 0 ? unit : ""}</text>`;
  }).join("");

  const tgt = opt.target
    ? `<line class="gc-tgt" x1="${padL}" y1="${cy(opt.target).toFixed(1)}" x2="${W - padR}" y2="${cy(opt.target).toFixed(1)}"/>
       <rect class="gc-tag" x="${W - padR - 62}" y="${(cy(opt.target) - 15).toFixed(1)}" width="62" height="13" rx="6"/>
       <text class="gc-tagt" x="${W - padR - 31}" y="${(cy(opt.target) - 5.5).toFixed(1)}" text-anchor="middle">target ${Math.round(opt.target)}${unit}</text>`
    : "";

  const dots = rows
    .map(
      (
        p,
        i
      ) => `<g class="gc-dot" style="--anim:${0.45 + i * 0.09}s"><circle class="gc-halo" cx="${cx(i).toFixed(1)}" cy="${cy(p.value).toFixed(1)}" r="9"/>
      <circle cx="${cx(i).toFixed(1)}" cy="${cy(p.value).toFixed(1)}" r="4.5"/>
      <title>${esc(p.label)}: ${Math.round(p.value)}${unit}${p.note ? " · " + esc(p.note) : ""}</title></g>`
    )
    .join("");

  const step = rows.length > 8 ? Math.ceil(rows.length / 7) : 1;
  const xlab = rows
    .map((p, i) =>
      i % step === 0 || i === rows.length - 1
        ? `<text class="gc-ax" x="${cx(i).toFixed(1)}" y="${H - 8}" text-anchor="${rows.length === 1 ? "middle" : i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"}">${esc(p.label)}</text>`
        : ""
    )
    .join("");

  return `<div class="gchart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.alt || "Progress chart")}" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${opt.colour || "#0e7357"}" stop-opacity=".42"/>
        <stop offset="70%" stop-color="${opt.colour || "#0e7357"}" stop-opacity=".08"/>
        <stop offset="100%" stop-color="${opt.colour || "#0e7357"}" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}${tgt}
      ${area ? `<path class="gc-area anim" d="${area}" fill="url(#${uid})"/>` : ""}
      ${rows.length > 1 ? `<path class="gc-line anim" d="${smooth || line}" pathLength="1"/>` : ""}
      ${dots}${xlab}
    </svg>
    <div class="gc-legend">
      <span><i class="gc-k"></i>${esc(opt.series || "Your scores")}</span>
      ${opt.target ? `<span><i class="gc-k tgt"></i>Target</span>` : ""}
      ${opt.foot ? `<span class="gc-foot">${esc(opt.foot)}</span>` : ""}
    </div>
  </div>`;
}

/* ---------- donut ----------
   segments: [{ label, value, colour }] — values need no normalising.
   Centre shows a headline the caller controls, so the ring always has meaning
   even when every segment is zero. */
function pfDonut(segments, opt) {
  opt = opt || {};
  const rows = (segments || []).filter((s) => s && isFinite(s.value) && s.value >= 0);
  const total = rows.reduce((a, s) => a + s.value, 0);
  const R = 58,
    W = 17,
    C = 2 * Math.PI * R;
  /* the app's own green-led palette, so a chart never looks bolted on */
  const palette = ["#0e7357", "#22c58b", "#ffb020", "#5aa9ff", "#f472b6", "#7c5cff"];
  const many = rows.length > 1;
  /* A 3px breath between slices. Round caps made small slices look like beads
     and, at 2 points in a 7-subject mix, swallowed the gap entirely; butt caps
     with a measured gap keep every slice readable down to one subject. */
  const gapPx = many ? Math.min(10, C * 0.012) : 0;
  let offset = 0;
  const arcs = rows
    .map((s, i) => {
      const share = total ? s.value / total : 0;
      const raw = share * C;
      const len = Math.max(0.001, raw - (many ? gapPx : 0));
      const arc = `<circle class="dn-seg" style="--len:${len.toFixed(2)};--gap:${(C - len).toFixed(2)};--anim:${0.12 + i * 0.1}s"
        cx="84" cy="84" r="${R}" fill="none"
        stroke="${s.colour || palette[i % palette.length]}"
        stroke-width="${W}" stroke-linecap="${many ? "butt" : "round"}"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 84 84)">
        <title>${esc(s.label)}: ${Math.round(s.value)}${opt.unit || ""} (${total ? Math.round(share * 100) : 0}%)</title></circle>`;
      offset += raw;
      return arc;
    })
    .join("");
  const legend = rows
    .map((s, i) => {
      const pct = total ? Math.round((s.value / total) * 100) : 0;
      const col = s.colour || palette[i % palette.length];
      return `<span class="dn-li"><i style="background:${col}"></i><span class="dn-name">${esc(s.label)}</span>
        <span class="dn-val">${Math.round(s.value)}</span><b>${pct}%</b>
        <span class="dn-bar"><i style="width:${pct}%;background:${col}"></i></span></span>`;
    })
    .join("");
  return `<div class="gdonut">
    <svg viewBox="0 0 168 168" role="img" aria-label="${esc(opt.alt || "Breakdown")}">
      <circle class="dn-track" cx="84" cy="84" r="${R}" fill="none" stroke-width="${W}"/>
      ${arcs}
      ${
        opt.centre
          ? `<text class="dn-big" x="84" y="82" text-anchor="middle">${esc(opt.centre)}</text>
      <text class="dn-sub" x="84" y="100" text-anchor="middle">${esc(opt.centreLabel || "")}</text>`
          : ""
      }
    </svg>
    <div class="dn-legend">${legend}</div>
  </div>`;
}
