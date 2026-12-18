/** Compares the item sets and datestamps written by stream.ts (--out) with the current entries list. */
const [dir, entriesFile] = Deno.args;
const load = async (n: string) =>
  JSON.parse(await Deno.readTextFile(`${dir}/${n}-modified.json`))
    .items as Record<string, string | null>;
const sets = {
  qlever: await load("qlever"),
  scholarly: await load("scholarly"),
} as Record<string, Record<string, string | null>>;
const old = JSON.parse(await Deno.readTextFile(entriesFile)).results.bindings
  .map((b: { item: { value: string } }) => b.item.value.split("/").pop()!);
const current = new Set<string>(old);
const ids = (n: string) => new Set(Object.keys(sets[n]));
const inter = (a: Set<string>, b: Set<string>) =>
  [...a].filter((x) => b.has(x)).length;
const q = ids("qlever"), s = ids("scholarly");
console.log({
  current: current.size,
  qlever: q.size,
  scholarly: s.size,
  qleverAndCurrent: inter(q, current),
  scholarlyAndCurrent: inter(s, current),
  qleverAndScholarly: inter(q, s),
  onlyQlever: q.size - inter(q, s),
  onlyScholarly: s.size - inter(q, s),
  currentNotInQlever: [...current].filter((x) => !q.has(x)).length,
  currentNotInScholarly: [...current].filter((x) => !s.has(x)).length,
});
for (const n of Object.keys(sets)) {
  const d = Object.values(sets[n]).filter(Boolean).sort() as string[];
  console.log(
    n,
    "withDate",
    d.length,
    "min",
    d[0],
    "max",
    d.at(-1),
    "last24h",
    d.filter((x) => x > new Date(Date.now() - 864e5).toISOString()).length,
    "last7d",
    d.filter((x) => x > new Date(Date.now() - 7 * 864e5).toISOString()).length,
  );
}
// Items in both: do datestamps agree?
let same = 0, qNewer = 0, sNewer = 0;
const diffs: string[] = [];
for (const id of q) {
  if (s.has(id)) {
    const a = sets.qlever[id], b = sets.scholarly[id];
    if (a === b) same++;
    else if (a! > b!) {
      qNewer++;
      diffs.push(`${id} q=${a} s=${b}`);
    } else {
      sNewer++;
      diffs.push(`${id} q=${a} s=${b}`);
    }
  }
}
console.log(
  { same, qleverNewer: qNewer, scholarlyNewer: sNewer },
  diffs.slice(0, 5),
);
const onlyQ = [...q].filter((x) => !s.has(x));
console.log("sample onlyQlever", onlyQ.slice(0, 8).join(","));
console.log(
  "sample onlyScholarly",
  [...s].filter((x) => !q.has(x)).slice(0, 8).join(","),
);
console.log(
  "sample currentNotInQlever",
  [...current].filter((x) => !q.has(x)).slice(0, 8).join(","),
);
