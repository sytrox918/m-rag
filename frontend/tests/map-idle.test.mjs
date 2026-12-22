import { test } from "node:test";
import assert from "node:assert/strict";
import { watchMapIdle } from "../src/app/map-idle.ts";

function clock(seconds = 15) {
  let time = 0;
  let folds = 0;
  const host = new EventTarget(),
    page = new EventTarget();
  const timers = new Set();
  host.setTimeout = (fn, ms) => {
    const timer = { fn, at: time + ms };
    timers.add(timer);
    return timer;
  };
  host.clearTimeout = (t) => timers.delete(t);
  const stop = watchMapIdle(
    seconds,
    () => folds++,
    host,
    page,
    () => time,
  );
  return {
    host,
    page,
    stop,
    timers,
    folds: () => folds,
    advance(ms, suspended = false) {
      time += ms;
      if (!suspended) for (const t of [...timers]) if (t.at <= time) t.fn();
    },
  };
}

test("Studying by keyboard or touch extends the map deadline without polling", () => {
  const c = clock();
  for (const type of [
    "keydown",
    "pointermove",
    "wheel",
    "touchmove",
    "pointerdown",
    "input",
  ]) {
    c.advance(14500);
    c.host.dispatchEvent(new Event(type));
    assert.equal(c.timers.size, 1);
  }
  c.advance(14999);
  assert.equal(c.folds(), 0);
  c.advance(1);
  assert.equal(c.folds(), 1);
  assert.equal(c.timers.size, 0);
});

test("A hidden or suspended page folds when restored, even before the delayed timer fires", () => {
  const c = clock();
  c.page.hidden = true;
  c.advance(14000, true);
  c.host.dispatchEvent(new Event("pointermove"));
  c.advance(1500, true);
  c.page.hidden = false;
  c.page.dispatchEvent(new Event("visibilitychange"));
  c.host.dispatchEvent(new Event("pageshow"));
  assert.equal(c.folds(), 1);
  assert.equal(c.timers.size, 0);
});

test("Never and unmount leave no timer, and a late input cannot rescue an expired map", () => {
  const c = clock(0);
  assert.equal(c.timers.size, 0);
  const previous = clock();
  previous.stop();
  previous.advance(20000);
  assert.equal(previous.folds(), 0);
  const expired = clock();
  expired.advance(16000, true);
  expired.host.dispatchEvent(new Event("keydown"));
  assert.equal(expired.folds(), 1);
});
