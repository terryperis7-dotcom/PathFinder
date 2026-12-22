/* The session room is retired.

   There used to be two places a session could happen: this page, a text room
   with a focus list and notes, and the call in lesson/. Two rooms for one
   session meant two clocks, two ideas of "started", and a learner with two
   buttons that both said the same thing. A session is a video call now, so this
   page does one job: it forwards an old link to the call for the same booking.

   The link is set before the forward so a browser with scripts off still has a
   way through. ?b=<booking id> is the only parameter the call needs. */
(function () {
  const id = new URLSearchParams(location.search).get("b");
  const target = "../lesson/index.html" + (id ? "?b=" + encodeURIComponent(id) : "");
  const link = document.getElementById("roomFallback");
  if (link) link.href = target;
  location.replace(target);
})();
