/* CORS + JSON, in one place, so five functions cannot disagree about them. */

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function preflight(req: Request): Response | null {
  return req.method === "OPTIONS" ? new Response("ok", { headers: CORS }) : null;
}

/** Plain, non-secret text (Daraja's callback expects a JSON envelope, not this). */
export function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}
