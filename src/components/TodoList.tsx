"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { pageLabel } from "@/lib/fixText";
import { applyLayout, buildTodo, visibleTodo, withGlossary, type TodoItem, type TodoLayout } from "@/lib/todo";
import type { CheckResult } from "@/lib/schemas/check";

/**
 * The report's list of recommended fixes (one list, no deadlines: Kwez does the work), with an
 * "Arrange tips" mode: drag tips (or use the arrows) to change their order, untick tips to leave
 * them out, then save. The saved order is
 * stored on the audit and used by the PDF too.
 */
export function TodoSection({
  auditId,
  site,
  results,
  layout,
  onLayoutSaved,
}: {
  auditId: string;
  /** The audited site, so its own pages show as short paths. */
  site?: string;
  results: CheckResult[];
  layout: TodoLayout | null;
  onLayoutSaved: (layout: TodoLayout | null) => void;
}) {
  const items = useMemo(() => buildTodo(results, layout), [results, layout]);
  const shown = visibleTodo(items);
  const hiddenCount = items.length - shown.length;
  const [editing, setEditing] = useState(false);

  return (
    <section id="todo" aria-labelledby="todo-title" className="scroll-mt-4">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="todo-title" className="text-2xl">Recommended fixes</h2>
          <p className="mt-2 text-sm text-ink-soft">
            {editing
              ? "Drag a tip by its handle, or use the arrows, to move it. Untick a tip to leave it out of the report and the PDF."
              : `${shown.length} fix${shown.length === 1 ? "" : "es"} ${layout ? "in the order we recommend making them." : "we recommend, technical fixes first, then by value."}`}
          </p>
        </div>
        {!editing && items.length > 1 && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-input border border-line bg-paper-3 px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent"
          >
            <HandleIcon />
            Arrange tips
          </button>
        )}
      </div>
      {editing ? (
        <TodoArranger
          auditId={auditId}
          results={results}
          layout={layout}
          onDone={(saved) => {
            if (saved !== undefined) onLayoutSaved(saved);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <TodoList items={shown} site={site} />
          {hiddenCount > 0 && (
            <p className="mt-4 text-sm text-ink-soft">
              {hiddenCount} tip{hiddenCount === 1 ? " is" : "s are"} hidden from this report and the PDF.{" "}
              <button type="button" onClick={() => setEditing(true)} className="font-semibold text-accent underline underline-offset-2 hover:text-accent-strong">
                Show or hide tips
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function TodoList({ items, site }: { items: TodoItem[]; site?: string }) {
  if (!items.length) {
    return (
      <p className="rounded-card border border-line bg-card p-6 text-ink-soft">
        Nothing to fix among the checks we could assess. Checks marked Unable to Verify are listed in the full report below.
      </p>
    );
  }
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <TodoCard key={item.checkId} item={item} n={i + 1} site={site} />
      ))}
    </ol>
  );
}

function sameOrder(a: string[], b: string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function TodoArranger({
  auditId,
  results,
  layout,
  onDone,
}: {
  auditId: string;
  results: CheckResult[];
  layout: TodoLayout | null;
  /** Called with the saved layout, or undefined when cancelled. */
  onDone: (saved?: TodoLayout | null) => void;
}) {
  const defaults = useMemo(() => buildTodo(results), [results]);
  const defaultOrder = useMemo(() => defaults.map((t) => t.checkId), [defaults]);
  const [order, setOrder] = useState<string[]>(() => applyLayout(defaults, layout ?? { order: [], hidden: [] }).map((t) => t.checkId));
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(layout?.hidden ?? []));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const draft = useMemo(() => withGlossary(applyLayout(defaults, { order, hidden: [...hidden] })), [defaults, order, hidden]);
  const byId = useMemo(() => new Map(draft.map((t) => [t.checkId, t])), [draft]);
  const isDefault = sameOrder(order, defaultOrder) && hidden.size === 0;

  /** Move a tip to another tip's place. */
  function moveTo(id: string, targetId: string) {
    if (id === targetId || !byId.has(id) || !byId.has(targetId)) return;
    setOrder((o) => {
      const next = o.filter((x) => x !== id);
      const at = next.indexOf(targetId) + (o.indexOf(id) < o.indexOf(targetId) ? 1 : 0);
      next.splice(at, 0, id);
      return next;
    });
  }

  function step(id: string, dir: -1 | 1) {
    const item = byId.get(id)!;
    const i = order.indexOf(id);
    const target = order[i + dir];
    if (!target) return;
    moveTo(id, target);
    setAnnounce(`${item.title} moved to position ${i + dir + 1} of ${order.length}.`);
  }

  // Pointer dragging (works for mouse, touch and pen): follow the pointer and move the tip to
  // whichever tip is under it.
  function onPointerDown(e: React.PointerEvent, id: string) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(id);
  }
  function hitTest(x: number, y: number) {
    if (!dragging) return;
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-todo-id]");
    const target = el?.dataset.todoId;
    if (target && listRef.current?.contains(el!)) moveTo(dragging, target);
  }
  const hitTestRef = useRef(hitTest);
  useEffect(() => {
    hitTestRef.current = hitTest;
  });
  const pointer = useRef<{ x: number; y: number } | null>(null);
  function onPointerMove(e: React.PointerEvent) {
    if (!dragging) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    hitTest(e.clientX, e.clientY);
  }
  // While dragging near the top or bottom of the screen, scroll the page so a tip can travel the
  // whole list.
  useEffect(() => {
    if (!dragging) return;
    let frame = 0;
    const edge = 80;
    const tick = () => {
      const p = pointer.current;
      if (p) {
        const dy = p.y < edge ? -(edge - p.y) / 4 : p.y > window.innerHeight - edge ? (p.y - (window.innerHeight - edge)) / 4 : 0;
        if (dy) {
          window.scrollBy(0, dy);
          hitTestRef.current(p.x, p.y);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      pointer.current = null;
    };
  }, [dragging]);
  function onPointerUp() {
    if (!dragging) return;
    const item = byId.get(dragging);
    if (item) setAnnounce(`${item.title} is now number ${order.indexOf(dragging) + 1} of ${order.length}.`);
    setDragging(null);
  }

  function toggle(id: string) {
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    const next: TodoLayout | null = isDefault ? null : { order, hidden: order.filter((id) => hidden.has(id)) };
    try {
      const res = await fetch(`/api/audits/${auditId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ todoLayout: next }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't save.");
      onDone(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
      setSaving(false);
    }
  }

  let n = 0;
  return (
    <div>
      <div ref={listRef} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <ol className="space-y-2">
          {draft.map((item, i) => {
            if (!item.hidden) n++;
            return (
              <li
                key={item.checkId}
                data-todo-id={item.checkId}
                className={`flex items-center gap-2 rounded-card border bg-card py-2 pl-1.5 pr-2 sm:gap-3 sm:pr-3 ${dragging === item.checkId ? "border-accent bg-accent-soft" : "border-line"} ${item.hidden ? "text-ink-soft" : ""}`}
              >
                <button
                  type="button"
                  aria-label={`Drag to move ${item.title}`}
                  title="Drag to move"
                  onPointerDown={(e) => onPointerDown(e, item.checkId)}
                  className={`grid size-9 shrink-0 touch-none place-items-center rounded-input text-ink-soft hover:bg-paper-2 hover:text-ink ${dragging === item.checkId ? "cursor-grabbing" : "cursor-grab"}`}
                >
                  <HandleIcon />
                </button>
                <span className="hidden size-7 shrink-0 place-items-center rounded-full sm:grid bg-paper text-xs font-semibold tabular-nums text-ink-soft" aria-hidden="true">
                  {item.hidden ? "–" : n}
                </span>
                <span className={`min-w-0 flex-1 text-sm font-semibold leading-snug ${item.hidden ? "line-through decoration-ink-soft/60" : ""}`}>{item.title}</span>
                <span className="hidden shrink-0 rounded-full bg-paper px-2.5 py-0.5 text-xs text-ink-soft sm:inline">{item.impact} impact</span>
                <div className="flex shrink-0 items-center">
                  <button type="button" aria-label={`Move ${item.title} up`} disabled={i === 0} onClick={() => step(item.checkId, -1)} className="grid size-9 place-items-center rounded-input text-ink-soft hover:bg-paper-2 hover:text-ink">
                    <Arrow up />
                  </button>
                  <button type="button" aria-label={`Move ${item.title} down`} disabled={i === draft.length - 1} onClick={() => step(item.checkId, 1)} className="grid size-9 place-items-center rounded-input text-ink-soft hover:bg-paper-2 hover:text-ink">
                    <Arrow />
                  </button>
                </div>
                <label className="flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-input px-1.5 text-xs font-semibold text-ink-2 hover:bg-paper-2">
                  <input type="checkbox" checked={!item.hidden} onChange={() => toggle(item.checkId)} aria-label={`Show ${item.title}`} className="size-4 accent-accent" />
                  <span className="hidden sm:inline" aria-hidden="true">Show</span>
                </label>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div className="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center gap-3 border-t border-line bg-paper py-4">
        <button type="button" onClick={save} disabled={saving} aria-busy={saving || undefined} className="min-h-10 whitespace-nowrap rounded-input bg-accent px-5 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-strong">
          {saving ? "Saving…" : "Save order"}
        </button>
        <button type="button" onClick={() => onDone()} disabled={saving} className="min-h-10 whitespace-nowrap rounded-input border border-line bg-paper-3 px-5 py-2 text-sm font-semibold hover:border-accent hover:text-accent">
          Cancel
        </button>
        <button
          type="button"
          disabled={saving || isDefault}
          onClick={() => {
            setOrder(defaultOrder);
            setHidden(new Set());
            setAnnounce("Back to the recommended order, with every tip shown.");
          }}
          className="min-h-10 whitespace-nowrap rounded-input px-3 py-2 text-sm font-semibold text-ink-soft hover:text-accent"
        >
          Reset to recommended order
        </button>
        {error && (
          <p role="alert" className="text-sm text-fail">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function HandleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor">
      {[3, 7, 11].map((y) => [4.5, 9.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.25" />))}
    </svg>
  );
}

function Arrow({ up = false }: { up?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={up ? undefined : { transform: "rotate(180deg)" }}>
      <path d="M7 11.5v-9M3 6.5l4-4 4 4" />
    </svg>
  );
}

function TodoCard({ item, n, site }: { item: TodoItem; n: number; site?: string }) {
  return (
    <li className="rounded-card border border-line bg-card p-4 sm:p-5 break-inside-avoid">
      <div className="flex gap-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper text-sm font-semibold tabular-nums text-ink-soft" aria-hidden="true">
          {n}
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <h4 className="font-semibold leading-snug">{item.title}</h4>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {item.status === "partial" && <span className="rounded-full bg-partial-soft px-2.5 py-0.5 font-semibold text-partial">Partly done</span>}
              <span className="rounded-full bg-paper px-2.5 py-0.5 text-ink-soft">{item.impact} impact</span>
            </div>
          </div>
          <p className="text-sm text-ink-soft">{item.why}</p>
          <p className="text-sm">
            <span className="font-semibold">The fix: </span>
            {item.change}
          </p>
          {item.pages.length > 0 && (
            <p className="text-xs text-ink-soft">
              <span className="font-semibold text-ink">Pages: </span>
              {item.pages.slice(0, 5).map((p, i) => (
                <span key={p}>
                  {i > 0 && ", "}
                  <a href={p} target="_blank" rel="noopener noreferrer" title={p} className="inline-block max-w-full truncate whitespace-nowrap align-bottom underline decoration-line underline-offset-2 hover:text-accent sm:max-w-[28rem]">
                    {pageLabel(p, site)}
                  </a>
                </span>
              ))}
              {item.pages.length > 5 && ` and ${item.pages.length - 5} more`}
            </p>
          )}
          {item.explain.length > 0 && (
            <dl className="space-y-1.5 border-l-2 border-accent-soft pl-3 text-xs">
              {item.explain.map((e) => (
                <div key={e.term}>
                  <dt className="inline font-semibold">{e.question.replace("'", "’")} </dt>
                  <dd className="m-0 inline text-ink-2">{e.definition.charAt(0).toUpperCase() + e.definition.slice(1)}</dd>
                </div>
              ))}
            </dl>
          )}
          <p className="text-xs text-ink-soft">
            <a href={`#check-${item.checkId}`} className="hover:text-accent">Check {item.checkId} in the full report</a>
          </p>
        </div>
      </div>
    </li>
  );
}
