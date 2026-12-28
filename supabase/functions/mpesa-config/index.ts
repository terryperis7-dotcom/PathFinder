/* GET /functions/v1/mpesa-config
 *
 * "Is payment switched on here?" — answered without a single secret in the body,
 * so the page can say "not configured on this deployment" instead of offering a
 * button that is guaranteed to fail.
 */
import { json, preflight } from "../_shared/http.ts";
import {
  callbackAddress,
  configured,
  env,
  missing,
  mode,
} from "../_shared/daraja.ts";

function handle(req: Request): Response {
  const pre = preflight(req);
  if (pre) return pre;
  const shortcode = env("MPESA_SHORTCODE");
  /* The address Safaricom is told to call, and whether it is one it will accept.
     A URL is not a secret — it is the same public function address the browser
     already knows — and publishing it here is what lets the console say "this is
     the string Safaricom is refusing" instead of leaving somebody to read logs
     after a failed prompt. */
  const cb = callbackAddress();
  return json({
    configured: configured(),
    mode: mode(),
    callback: { ok: cb.ok, url: cb.url, why: cb.why || null },
    /* the last four digits only, which is what a shop assistant would need to
       recognise the till and what nobody could use to send money */
    shortcode_tail: shortcode ? shortcode.slice(-4) : "",
    missing: missing(),
    currency: "KES",
  });
}

Deno.serve(async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    console.error("mpesa-config crashed", e);
    return json({
      error: "The M-Pesa status function stopped before it could answer.",
      code: "crashed",
    }, 500);
  }
});
