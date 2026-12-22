type Concept = {
  title: string;
  ref: { document_id: string; unit_id: string; start_seconds?: number };
  parents: string[];
  mastery: number;
  until?: number;
  mechanism?: string;
  fragile?: boolean;
  repairFor?: string;
  finding?: {
    result: string;
    choice?: string;
    correction?: string;
    quote?: string;
    path?: string[];
  };
};
type Bridge = { a: string; b: string };

// Keep numbers and technical distinctions (e.g. FP16 vs FP32). Only
// collapse an initialism when the material itself supplies its expansion.
function words(title: string) {
  return (
    title
      .normalize("NFKC")
      .toLowerCase()
      .replace(/c\+\+/g, "cplusplus")
      .replace(/c#/g, "csharp")
      .match(/[\p{L}\p{N}]+/gu) || []
  );
}
function signature(title: string) {
  const tokens = words(title).filter(
    (t) =>
      ![
        "a",
        "an",
        "the",
        "of",
        "to",
        "and",
        "introduction",
        "basics",
        "overview",
        "fundamentals",
      ].includes(t),
  );
  return (
    tokens
      .map((t) =>
        t.length > 4 && !/(ss|is|us|ics)$/.test(t) ? t.replace(/s$/, "") : t,
      )
      .sort()
      .join(" ") ||
    words(title).join(" ") ||
    title
  );
}

export function projectMap(
  source: Record<string, Concept>,
  bridges: Bridge[],
  doc: string,
) {
  const entries = Object.entries(source).filter(
    ([, n]) => !doc || n.ref.document_id === doc,
  );
  const aliases = new Map<string, Set<string>>();
  for (const [, n] of entries) {
    const match = n.title.match(/^(.+?)\s*\(([A-Z][A-Z0-9]{1,8})\)$/);
    if (!match) continue;
    const key = signature(match[2]);
    const names = aliases.get(key) ?? new Set<string>();
    names.add(signature(match[1]));
    aliases.set(key, names);
  }
  const groups = new Map<string, string[]>();
  for (const [k, n] of entries) {
    const key = signature(n.title.replace(/\s*\([A-Z][A-Z0-9]{1,8}\)$/, ""));
    const expansions = aliases.get(key);
    const label = expansions?.size === 1 ? [...expansions][0] : key;
    const group = groups.get(label) ?? [];
    group.push(k);
    groups.set(label, group);
  }
  const representative = new Map<string, string>();
  const members = new Map<string, string[]>();
  for (const group of groups.values()) {
    const first = group[0];
    members.set(first, group);
    for (const k of group) representative.set(k, first);
  }
  const ids = [...members.keys()];
  const parents = new Map<string, string[]>(),
    scores = new Map<string, number>();
  for (const [k, group] of members) {
    const documents = new Set(group.map((id) => source[id].ref.document_id));
    const dependencies = new Set(
      group
        .flatMap((id) => source[id].parents)
        .map((id) => representative.get(id))
        .filter((p): p is string => !!p && p !== k),
    );
    parents.set(k, [...dependencies]);
    const seconds = Math.max(
      ...group.map(
        (id) => (source[id].until ?? 0) - (source[id].ref.start_seconds ?? 0),
      ),
    );
    scores.set(
      k,
      8 * (documents.size - 1) +
        Math.min(2, dependencies.size) +
        Math.min(2, Math.max(0, seconds) / 120),
    );
  }
  const boost = (key: string, amount: number) =>
    scores.set(key, (scores.get(key) ?? 0) + amount);
  for (const list of parents.values()) for (const p of list) boost(p, 3);
  const links = new Map<string, Bridge>();
  for (const bridge of bridges) {
    const a = representative.get(bridge.a),
      b = representative.get(bridge.b);
    if (a && b && a !== b) links.set(JSON.stringify([a, b].sort()), { a, b });
  }
  for (const { a, b } of links.values()) {
    boost(a, 4);
    boost(b, 4);
  }
  const chosen = new Set<string>();
  if (doc) ids.forEach((k) => chosen.add(k));
  else {
    // Reserve one place per mapped source, then fill the overview with
    // connected foundations, recurring topics and substantial segments.
    const ranked = ids.sort((a, b) => scores.get(b)! - scores.get(a)!);
    const covered = new Set<string>();
    for (const k of ranked) {
      const docs = members.get(k)!.map((id) => source[id].ref.document_id);
      if (docs.some((d) => !covered.has(d))) chosen.add(k);
      docs.forEach((d) => covered.add(d));
    }
    const limit = Math.min(8, Math.ceil(ids.length * 0.6));
    for (const k of ranked) {
      if (chosen.size >= limit) break;
      chosen.add(k);
    }
  }
  const nodes = Object.fromEntries(
    [...chosen].map((k) => [
      k,
      { ...source[k], parents: parents.get(k)!.filter((p) => chosen.has(p)) },
    ]),
  );
  return {
    nodes,
    members,
    representative,
    bridges: [...links.values()].filter(
      ({ a, b }) => chosen.has(a) && chosen.has(b),
    ),
  };
}
