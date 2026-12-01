/* GET /functions/v1/mpesa-config
 *
 * "Is payment switched on here?" — answered without a single secret in the body,
 * so the page can say "not configured on this deployment" instead of offering a
 * button that is guaranteed to fail.
 */
import { json, preflight } from "../_shared/http.ts";
import { configured, env, missing, mode } from "../_shared/daraja.ts";

Deno.serve((req) => {
  const pre = preflight(req);
  if (pre) return pre;
  const shortcode = env("MPESA_SHORTCODE");
  return json({
    configured: configured(),
    mode: mode(),
    /* the last four digits only, which is what a shop assistant would need to
       recognise the till and what nobody could use to send money */
    shortcode_tail: shortcode ? shortcode.slice(-4) : "",
    missing: missing(),
    currency: "KES",
  });
});
