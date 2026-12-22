// Use wall time so a suspended tab cannot reopen an expired map when it wakes up.
export function watchMapIdle(
  seconds: number,
  fold: () => void,
  host = window,
  page = document,
  now = Date.now,
) {
  if (!seconds) return;
  const delay = seconds * 1000;
  let deadline = now() + delay;
  let stopped = false;
  let timer = host.setTimeout(check, delay);
  function check() {
    if (stopped) return;
    host.clearTimeout(timer);
    const remaining = deadline - now();
    if (remaining > 0) {
      timer = host.setTimeout(check, remaining);
    } else {
      stop();
      fold();
    }
  }
  function activity() {
    if (now() >= deadline) check();
    else if (!page.hidden) deadline = now() + delay;
  }
  const inputs = [
    "pointermove",
    "pointerdown",
    "keydown",
    "wheel",
    "touchmove",
    "input",
  ];
  function stop() {
    stopped = true;
    host.clearTimeout(timer);
    for (const name of inputs) host.removeEventListener(name, activity, true);
    page.removeEventListener("visibilitychange", check);
    host.removeEventListener("pageshow", check);
  }
  for (const name of inputs)
    host.addEventListener(name, activity, { capture: true, passive: true });
  page.addEventListener("visibilitychange", check);
  host.addEventListener("pageshow", check);
  return stop;
}
