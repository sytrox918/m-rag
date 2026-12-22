type PlannedItem = { uid: string; reason: string };
type Day = {
  activity?: { stage: string; ref: { unit_id: string } } | null;
  minutes: number;
  completedToday?: number;
  queue: PlannedItem[];
  candidates?: PlannedItem[];
};
export function dailyPlan(
  d: Day,
  minutes = d.minutes,
  candidates = d.candidates || d.queue,
) {
  const pending = Number(!!d.activity && d.activity.stage !== "complete");
  const slots = Math.max(
    0,
    Math.floor(minutes / 4) - (d.completedToday || 0) - pending,
  );
  const items = candidates
    .filter((item) => item.uid !== d.activity?.ref?.unit_id)
    .slice(0, slots);
  return { items, activityCount: items.length + pending, pending };
}
