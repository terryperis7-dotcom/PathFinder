/* Scheduled sessions (/student/sessions.html): every request, confirmed slot and
   completed session in one place, with chat, reschedule, review and report. */
renderMySessions();
/* is this deployment able to take money? asked once, then the card repaints */
if (typeof pfPayBoot === "function") pfPayBoot();
reveal();

/* The lesson room hands the learner here with #pay when a fee has just been
   agreed and signed. Land them on the card that owes it instead of at the top
   of a list they have to read first. */
function pfSessionsPayHash() {
  if (!/pay/i.test(location.hash || "")) return;
  const box = document.getElementById("sessionsBox");
  if (!box) return;
  const card =
    box.querySelector("[data-pay-start]")?.closest("[data-session]") ||
    box.querySelector("[data-pay-demo]")?.closest("[data-session]") ||
    box.querySelector("[data-session]");
  if (!card) return;
  card.classList.add("is-flagged");
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const pay = card.querySelector("[data-pay-start], [data-pay-demo]");
  if (pay && typeof pay.focus === "function") pay.focus({ preventScroll: true });
}
setTimeout(pfSessionsPayHash, 60);
window.addEventListener("hashchange", pfSessionsPayHash);
