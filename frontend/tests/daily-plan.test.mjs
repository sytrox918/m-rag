import test from "node:test";
import assert from "node:assert/strict";
import { dailyPlan } from "../src/app/daily-plan.ts";

const queue = ["a", "b", "c", "d"].map((uid) => ({ uid, reason: "due" }));
const question = { stage: "question", ref: { unit_id: "c" } };
test("Resume a question exactly once even when outside the queue budget", () => {
  const state = { queue, minutes: 8, activity: question };
  assert.deepEqual(dailyPlan(state).items, queue.slice(0, 1));
  assert.equal(dailyPlan(state).activityCount, 2);
  assert.deepEqual(
    dailyPlan(state, 16).items.map((i) => i.uid),
    ["a", "b", "d"],
  );
  assert.equal(dailyPlan(state, 5).items.length, 0);
});
test("Completed questions do not reserve an additional slot", () => {
  const state = {
    queue,
    minutes: 12,
    activity: { ...question, stage: "complete" },
    completedToday: 1,
  };
  assert.equal(dailyPlan(state).activityCount, 2);
  assert.equal(dailyPlan(state, 5).activityCount, 0);
  assert.equal(dailyPlan(state, 15, queue.slice(3)).activityCount, 1);
});
