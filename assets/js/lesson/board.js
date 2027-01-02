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
  /* 6 at an 800-wide board: a line that survives being shrunk onto a phone */
  size: 6,
  /* a straight-edge tool: line | arrow | rect | oval, or "" for freehand */
  shape: "",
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

/* The straight-edge tools. A shape stroke is two points — where the pointer
   went down and where it is now — so the same normalised coordinates that
   place a freehand line place a rectangle on a laptop and on a phone. */
const BOARD_SHAPES = { line: 1, arrow: 1, rect: 1, oval: 1 };
function boardShapeOf(v) {
  return BOARD_SHAPES[String(v || "")] ? String(v) : "";
}
function boardDrawShape(a, b, sh, size) {
  const ctx = Board.ctx;
  const x1 = a[0] * size.w,
    y1 = a[1] * size.h,
    x2 = b[0] * size.w,
    y2 = b[1] * size.h;
  ctx.fillStyle = ctx.strokeStyle;
  if (sh === "line" || sh === "arrow") {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (sh === "arrow") {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.max(10, ctx.lineWidth * 3.2);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - len * Math.cos(ang - 0.42), y2 - len * Math.sin(ang - 0.42));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - len * Math.cos(ang + 0.42), y2 - len * Math.sin(ang + 0.42));
      ctx.stroke();
    }
    return;
  }
  if (sh === "rect") {
    ctx.beginPath();
    ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.stroke();
    return;
  }
  if (sh === "oval") {
    ctx.beginPath();
    ctx.ellipse(
      (x1 + x2) / 2,
      (y1 + y2) / 2,
      Math.abs(x2 - x1) / 2,
      Math.abs(y2 - y1) / 2,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }
}
/* The stored width is in pixels at an 800-wide board. Shrinking that to a
   phone or a narrow split pane made a 6px pen a 4px hairline, which is the
   "cannot see what is written" complaint: the scale now floors at 1 (never
   thinner than the reference pen) and tops out at 2.4 on a big board, so the
   same stroke reads the same weight on a phone and on a monitor. */
function boardScale(w) {
  return Math.max(1, Math.min(2.4, (Number(w) || 0) / 800));
}
function boardDrawStroke(stroke) {
  const ctx = Board.ctx;
  const pts = (stroke && stroke.pts) || [];
  if (!ctx || pts.length < 1) return;
  const size = boardSize();
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.5, (Number(stroke.w) || 4) * boardScale(size.w));
  ctx.globalCompositeOperation = stroke.e ? "destination-out" : "source-over";
  ctx.strokeStyle = stroke.c || "#0c1b14";
  if (stroke.sh && pts.length >= 2) {
    boardDrawShape(pts[0], pts[pts.length - 1], stroke.sh, size);
    ctx.restore();
    return;
  }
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
    existing.sh = boardShapeOf(stroke.sh) || existing.sh;
    if (!fromRemote) Board.strokes = Board.strokes.filter((s) => s.id !== stroke.id).concat([existing]);
    boardRepaint();
    return false;
  }
  const clean = {
    id: String(stroke.id),
    c: String(stroke.c || "#0c1b14").slice(0, 9),
    w: Math.max(1, Math.min(60, Number(stroke.w) || 4)),
    e: Boolean(stroke.e),
    sh: boardShapeOf(stroke.sh),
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
    const isShape = Board.tool === "shape" && Boolean(Board.shape);
    const flat = Board.tool === "eraser";
    Board.draft = {
      id: uid("s"),
      c: Board.color,
      /* the eraser is a broad cloth, not a thin line: a 5px eraser erases
         nothing a person can see */
      w: flat ? 26 : Board.size,
      e: flat,
      sh: isShape ? Board.shape : "",
      pts: [point(ev)]
    };
    boardRepaint();
    ev.preventDefault();
  };

  const move = (ev) => {
    if (!drawing || !Board.draft) return;
    const p = point(ev);
    if (Board.draft.sh) {
      /* a shape is stretched from where it started: two points, redrawn whole */
      Board.draft.pts = [Board.draft.pts[0], p];
      boardRepaint();
      flush();
      ev.preventDefault();
      return;
    }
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
    if (stroke.sh && stroke.pts.length >= 2) {
      /* a tap is not a shape: below a fifth of the board there is nothing to see */
      const dx = Math.abs(stroke.pts[1][0] - stroke.pts[0][0]);
      const dy = Math.abs(stroke.pts[1][1] - stroke.pts[0][1]);
      if (dx < 0.02 && dy < 0.02) {
        boardRepaint();
        if (ev && ev.pointerId !== undefined) {
          try {
            c.releasePointerCapture(ev.pointerId);
          } catch (e) {}
        }
        return;
      }
    }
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
   Pen, Amber, the ink wells, the straight-edge tools, the eraser, Clear. */
function boardToolbar() {
  $$(".lsn-swatch").forEach((btn) =>
    btn.addEventListener("click", () => {
      Board.color = btn.dataset.color || "#059669";
      /* a colour picked while a shape is armed inks that shape; otherwise the pen */
      boardPickTool(Board.shape ? "shape" : "pen");
    })
  );
  $$("[data-shape]").forEach((btn) => btn.addEventListener("click", () => boardPickShape(btn.dataset.shape)));
  on("#toolEraser", "click", () => boardPickTool("eraser"));
  on("#trayEraser", "click", () => boardPickTool("eraser"));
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
  if (tool !== "shape") Board.shape = "";
  $$(".lsn-swatch").forEach((btn) => {
    const on = (tool === "pen" || tool === "shape") && btn.dataset.color === Board.color;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  $$("[data-shape]").forEach((btn) => {
    const on = tool === "shape" && btn.dataset.shape === Board.shape;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  ["toolEraser", "trayEraser"].forEach((id) => {
    const er = document.getElementById(id);
    if (!er) return;
    er.classList.toggle("is-on", tool === "eraser");
    er.setAttribute("aria-pressed", String(tool === "eraser"));
  });
  if (Board.canvas) Board.canvas.style.cursor = tool === "eraser" ? "cell" : "crosshair";
}
function boardPickShape(shape) {
  const sh = boardShapeOf(shape);
  if (!sh) return false;
  Board.shape = sh;
  boardPickTool("shape");
  return true;
}
