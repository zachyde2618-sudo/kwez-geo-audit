import { describe, expect, it } from "vitest";
import { CHECKS } from "@/lib/checks/catalogue";
import type { CheckResult, CheckStatus } from "@/lib/schemas/check";
import { GLOSSARY, TECHNICAL_ORDER, buildTodo, parseTodoLayout, priorityOf, visibleTodo } from "@/lib/todo";

function make(statuses: Record<string, CheckStatus>): CheckResult[] {
  return CHECKS.map((c) => ({
    id: c.id,
    status: statuses[c.id] ?? "unable",
    evidence: [],
    issue: `Issue for ${c.id}`,
    requiredChange: `Change for ${c.id}`,
    effort: c.effort,
    impact: c.impact,
    method: c.method,
    pages: [],
    notes: [],
  }));
}

describe("priorityOf", () => {
  it("is impact × check weight × category weight ÷ effort", () => {
    // High (3) × weight 3 × category 15 ÷ Quick win (1) = 135
    expect(priorityOf("High", 3, 15, "Quick win")).toBe(135);
    // Low (1) × 1 × 5 ÷ Major (3)
    expect(priorityOf("Low", 1, 5, "Major")).toBeCloseTo(5 / 3);
  });
});

describe("buildTodo", () => {
  it("includes every Fail and Partial and nothing else", () => {
    const todo = buildTodo(make({ "1.6": "fail", "1.7": "partial", "2.2": "pass", "3.1": "unable", "9.1": "fail" }));
    expect(todo.map((t) => t.checkId).sort()).toEqual(["1.6", "1.7", "9.1"]);
  });

  it("is one list: the most technical fixes first, in TECHNICAL_ORDER, then the rest by priority", () => {
    const todo = buildTodo(make({ "2.9": "fail", "5.3": "fail", "1.6": "fail", "2.1": "fail", "5.1": "fail", "3.1": "fail", "9.1": "fail" }));
    const ids = todo.map((t) => t.checkId);
    // 5.3, 5.1, 1.6 and 2.9 are in TECHNICAL_ORDER; then Kwez work (9.1, 2.1) by priority, then the rest.
    expect(ids.slice(0, 4)).toEqual(["5.3", "5.1", "1.6", "2.9"]);
    const rest = todo.slice(4);
    const kwez = rest.filter((t) => t.tag === "Kwez can fix this");
    expect(rest.slice(0, kwez.length)).toEqual(kwez);
    for (let i = 1; i < kwez.length; i++) expect(kwez[i - 1].priority).toBeGreaterThanOrEqual(kwez[i].priority);
    expect(ids[ids.length - 1]).toBe("3.1");
    expect("group" in todo[0]).toBe(false);
  });

  it("leads with the most technical fixes Zac named: lazy-loading/defer, Person sameAs, Organization schema, FAQPage, scripts, crawlability, dateModified", () => {
    const ids = ["9.13", "3.5", "6.1", "6.7", "9.3", "1.4", "9.9", "2.2", "2.10", "4.3", "7.1", "2.12", "8.2"];
    const todo = buildTodo(make(Object.fromEntries(ids.map((id) => [id, "fail"]))));
    expect(todo.slice(0, 7).map((t) => t.checkId)).toEqual(["2.12", "6.7", "6.1", "2.2", "2.10", "1.4", "8.2"]);
    expect(TECHNICAL_ORDER).toContain("2.11");
  });

  it("puts every technical fix before any DIY tweak outside the technical list", () => {
    const ids = ["1.6", "1.7", "2.8", "2.10", "3.1", "4.1", "5.1", "5.3", "6.1", "7.1", "8.1"];
    const todo = buildTodo(make(Object.fromEntries(ids.map((id) => [id, "fail"]))));
    const tags = todo.map((t) => t.tag);
    expect(tags.slice(tags.indexOf("DIY tweak"))).not.toContain("Kwez can fix this");
    expect(new Set(tags).size).toBe(2);
  });

  it("explains jargon such as schema markup only the first time it appears", () => {
    const todo = buildTodo(make({ "5.3": "fail", "5.1": "fail", "5.2": "fail" }));
    const schemaExplanations = todo.flatMap((t) => t.explain).filter((e) => e.term === "Schema markup");
    expect(schemaExplanations).toHaveLength(1);
    expect(todo[0].explain.some((e) => e.term === "Schema markup")).toBe(true);
  });

  it("returns an empty list when nothing failed", () => {
    expect(buildTodo(make({ "1.1": "pass" }))).toEqual([]);
  });
});

describe("custom to-do order", () => {
  const results = make({ "1.6": "fail", "5.3": "fail", "2.9": "fail", "5.1": "fail", "2.1": "fail" });

  it("follows the saved order across the whole list", () => {
    const def = buildTodo(results).map((t) => t.checkId);
    const wanted = [...def].reverse();
    expect(buildTodo(results, { order: wanted, hidden: [] }).map((t) => t.checkId)).toEqual(wanted);
    // Tips the saved order doesn't mention keep their default order, after the rest.
    const last = def.at(-1)!;
    const partial = buildTodo(results, { order: [last], hidden: [] }).map((t) => t.checkId);
    expect(partial).toEqual([last, ...def.slice(0, -1)]);
  });

  it("marks hidden tips, and visibleTodo leaves them out", () => {
    const todo = buildTodo(results, { order: [], hidden: ["5.3"] });
    expect(todo.find((t) => t.checkId === "5.3")!.hidden).toBe(true);
    expect(visibleTodo(todo).map((t) => t.checkId)).not.toContain("5.3");
    expect(visibleTodo(todo)).toHaveLength(4);
  });

  it("explains jargon on the first shown tip, skipping hidden ones", () => {
    const all = make(Object.fromEntries(CHECKS.map((c) => [c.id, "fail" as CheckStatus])));
    const base = buildTodo(all);
    const g = GLOSSARY.find((x) => base.filter((t) => x.re.test(`${t.title} ${t.why} ${t.change}`)).length >= 2)!;
    const users = base.filter((t) => g.re.test(`${t.title} ${t.why} ${t.change}`));
    expect(users[0].explain.map((e) => e.term)).toContain(g.entry.term);
    const todo = buildTodo(all, { order: [], hidden: [users[0].checkId] });
    expect(todo.find((t) => t.checkId === users[0].checkId)!.explain).toEqual([]);
    expect(todo.find((t) => t.checkId === users[1].checkId)!.explain.map((e) => e.term)).toContain(g.entry.term);
  });

  it("only accepts a list of check ids", () => {
    expect(parseTodoLayout({ order: ["1.6", "1.6", "2.9"], hidden: ["2.9"] })).toEqual({ order: ["1.6", "2.9"], hidden: ["2.9"] });
    expect(parseTodoLayout({ order: ["../etc"], hidden: [] })).toBeNull();
    expect(parseTodoLayout({ order: "1.6" })).toBeNull();
    expect(parseTodoLayout(null)).toBeNull();
  });
});
