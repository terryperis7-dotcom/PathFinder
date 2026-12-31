/* ============================================================
   Live lesson — the shared whiteboard.

   Strokes are stored and sent in normalised 0..1 coordinates, so the same line
   lands in the same place on a laptop and on a phone held sideways. The canvas
   is only a view of the stroke list: every resize repaints from that list, which
   is also how a late joiner gets the board.

   Sending: a stroke is broadcast while it is being drawn (throttled) and once
   more when the finger lifts, keyed by a stroke id — so the receiver replaces
   its copy instead of drawing the line twice.
   ============================================================ */

const Board = {
  canvas: null,
  ctx: null,
  strokes: [],
  draft: null,
  byId: {},
  tool: "pen",
  /* the two inks of the room: green for the pen, amber for the second hand */
  color: "#059669",
  size: 5,
  canClear: false,
  mine: new Set(),
  onStroke: null,
  onUndraw: null,
  onClear: null,
  wired: false,
  ratio: 1
};

function boardInit(options) {
  const o = options || {};
  Board.canvas = document.getElementById("boardCanvas");
  if (!Board.canvas) return false;
  Board.ctx = Board.canvas.getContext("2d");
  Board.canClear = Boolean(o.canClear);
  Board.onStroke = o.onStroke || null;
  Board.onUndraw = o.onUndraw || null;
  Board.onClear = o.onClear || null;
  boardResize();
  if (!Board.wired) {
    boardWirePointer();
    window.addEventListener("resize", boardResize);
    window.addEventListener("orientationchange", () => setTimeout(boardResize, 120));
    Board.wired = true;
  }
  boardRepaint();
  return true;
}

function boardSize() {
  const c = Board.canvas;
  if (!c) return { w: 0, h: 0 };
  const rect = c.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  Board.ratio = dpr;
  return { w, h };
}

function boardResize() {
  const size = boardSize();
  if (!size.w) return;
  if (Board.ctx) Board.ctx.setTransform(Board.ratio, 0, 0, Board.ratio, 0, 0);
  boardRepaint();
}

/* ---------- painting ---------- */
function boardClearCanvas() {
  const size = boardSize();
  if (!Board.ctx) return;
  Board.ctx.clearRect(0, 0, size.w, size.h);
}

function boardRepaint() {
  if (!Board.ctx) return;
  boardClearCanvas();
  Board.strokes.forEach((s) => boardDrawStroke(s));
  if (Board.draft) boardDrawStroke(Board.draft);
  toggle("#boardHint", Board.strokes.length === 0 && !Board.draft);
}

function boardDrawStroke(stroke) {
  const ctx = Board.ctx;
  const pts = (stroke && stroke.pts) || [];
  if (!ctx || pts.length < 1) return;
  const size = boardSize();
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  /* the stored width is in pixels at an 800-wide board */
  ctx.lineWidth = Math.max(1, (Number(stroke.w) || 4) * (size.w / 800));
  ctx.globalCompositeOperation = stroke.e ? "destination-out" : "source-over";
  ctx.strokeStyle = stroke.c || "#0c1b14";
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0] * size.w, pts[0][1] * size.h, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * size.w, pts[0][1] * size.h);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * size.w, pts[i][1] * size.h);
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- the stroke list ---------- */
function boardUpsert(stroke, fromRemote) {
  if (!stroke || !stroke.id || !Array.isArray(stroke.pts)) return false;
  const existing = Board.byId[stroke.id];
  if (existing) {
    /* the same stroke, longer: replace the points, do not draw a second line */
    existing.pts = stroke.pts;
    existing.w = stroke.w || existing.w;
    existing.c = stroke.c || existing.c;
    existing.e = Boolean(stroke.e);
    if (!fromRemote) Board.strokes = Board.strokes.filter((s) => s.id !== stroke.id).concat([existing]);
    boardRepaint();
    return false;
  }
  const clean = {
    id: String(stroke.id),
    c: String(stroke.c || "#0c1b14").slice(0, 9),
    w: Math.max(1, Math.min(40, Number(stroke.w) || 4)),
    e: Boolean(stroke.e),
    pts: stroke.pts
      .filter((p) => Array.isArray(p) && p.length === 2)
      .map((p) => [Math.max(0, Math.min(1, Number(p[0]) || 0)), Math.max(0, Math.min(1, Number(p[1]) || 0))])
  };
  if (!clean.pts.length) return false;
  Board.byId[clean.id] = clean;
  Board.strokes.push(clean);
  Board.draft = null;
  boardRepaint();
  return true;
}

function boardLoad(strokes) {
  Board.strokes = [];
  Board.byId = {};
  (Array.isArray(strokes) ? strokes : []).forEach((s) => boardUpsert(s, true));
  Board.strokes = Object.keys(Board.byId).map((k) => Board.byId[k]);
  boardRepaint();
}

function boardClear(local) {
  Board.strokes = [];
  Board.byId = {};
  Board.draft = null;
  boardRepaint();
  if (local && typeof Board.onClear === "function") Board.onClear();
}

/* Lines taken back by the person who drew them. The tutor clears the board; a
   learner clears their own working and nobody else's. */
function boardUndraw(ids) {
  const gone = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!gone.size) return 0;
  const before = Board.strokes.length;
  Board.strokes = Board.strokes.filter((s) => !gone.has(s.id));
  gone.forEach((id) => delete Board.byId[id]);
  boardRepaint();
  return before - Board.strokes.length;
}
function boardClearMine() {
  const ids = Array.from(Board.mine);
  Board.mine = new Set();
  const n = boardUndraw(ids);
  if (n && typeof Board.onUndraw === "function") Board.onUndraw(ids);
  return n;
}

/* ---------- pointer input ---------- */
function boardWirePointer() {
  const c = Board.canvas;
  if (!c) return;
  let drawing = false;
  let moved = 0;

  const point = (ev) => {
    const rect = c.getBoundingClientRect();
    const x = rect.width ? (ev.clientX - rect.left) / rect.width : 0;
    const y = rect.height ? (ev.clientY - rect.top) / rect.height : 0;
    return [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))];
  };

  const flush = throttle(() => {
    if (!Board.draft || typeof Board.onStroke !== "function") return;
    Board.onStroke(Board.draft);
  }, 80);

  const start = (ev) => {
    if (ev.button !== undefined && ev.button !== 0) return;
    drawing = true;
    moved = 0;
    try {
      c.setPointerCapture(ev.pointerId);
    } catch (e) {}
    Board.draft = {
      id: uid("s"),
      c: Board.color,
      w: Board.size,
      e: Board.tool === "eraser",
      pts: [point(ev)]
    };
    boardRepaint();
    ev.preventDefault();
  };

  const move = (ev) => {
    if (!drawing || !Board.draft) return;
    const p = point(ev);
    const last = Board.draft.pts[Board.draft.pts.length - 1];
    /* a point every couple of pixels is enough, and keeps the payload small */
    if (last && Math.abs(p[0] - last[0]) < 0.002 && Math.abs(p[1] - last[1]) < 0.002) return;
    Board.draft.pts.push(p);
    moved++;
    boardDrawStroke({ pts: [last, p], c: Board.draft.c, w: Board.draft.w, e: Board.draft.e });
    toggle("#boardHint", false);
    flush();
    ev.preventDefault();
  };

  const end = (ev) => {
    if (!drawing) return;
    drawing = false;
    const stroke = Board.draft;
    Board.draft = null;
    if (!stroke) return;
    if (stroke.pts.length === 1 && moved === 0) stroke.pts.push([stroke.pts[0][0] + 0.001, stroke.pts[0][1]]);
    boardUpsert(stroke, false);
    Board.mine.add(stroke.id);
    if (typeof Board.onStroke === "function") Board.onStroke(stroke);
    if (ev && ev.pointerId !== undefined) {
      try {
        c.releasePointerCapture(ev.pointerId);
      } catch (e) {}
    }
  };

  c.addEventListener("pointerdown", start);
  c.addEventListener("pointermove", move);
  c.addEventListener("pointerup", end);
  c.addEventListener("pointercancel", end);
  c.addEventListener("pointerleave", (ev) => {
    if (drawing) end(ev);
  });
}

/* ---------- the toolbar ----------
   Pen, Amber, Clear — and an eraser once the board has the whole stage. */
function boardToolbar() {
  $$(".lsn-swatch").forEach((btn) =>
    btn.addEventListener("click", () => {
      Board.color = btn.dataset.color || "#059669";
      boardPickTool("pen");
    })
  );
  on("#toolEraser", "click", () => boardPickTool("eraser"));
  on("#clearBoard", "click", () => {
    if (!Board.canClear) {
      toast(boardClearMine() ? "Your lines are off the board" : "You have not drawn anything yet");
      return;
    }
    boardClear(true);
    toast("Board cleared");
  });
}

function boardPickTool(tool) {
  Board.tool = tool;
  $$(".lsn-swatch").forEach((btn) => {
    const on = tool === "pen" && btn.dataset.color === Board.color;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  const er = document.getElementById("toolEraser");
  if (er) {
    er.classList.toggle("is-on", tool === "eraser");
    er.setAttribute("aria-pressed", String(tool === "eraser"));
  }
  if (Board.canvas) Board.canvas.style.cursor = tool === "eraser" ? "cell" : "crosshair";
}
