import { config } from "@/config";
import { CATEGORY_BY_ID, CHECK_BY_ID } from "@/lib/checks/catalogue";
import { cleanPages, tidyFix, type FixContext } from "@/lib/fixText";
import type { CheckResult, Effort, Impact } from "@/lib/schemas/check";

export interface GlossaryEntry {
  term: string;
  /** The question shown to the client, e.g. "What's a crawler?" */
  question: string;
  definition: string;
}

export interface TodoItem {
  checkId: string;
  categoryId: number;
  title: string;
  why: string;
  change: string;
  pages: string[];
  status: "fail" | "partial";
  impact: Impact;
  effort: Effort;
  /** Internal: used to put technical fixes first. Not shown to the client. */
  tag: "DIY tweak" | "Kwez can fix this";
  priority: number;
  /** Jargon explained here because this is its first appearance in the list. */
  explain: GlossaryEntry[];
  /** Hidden by the owner: left out of the report page and the PDF. */
  hidden: boolean;
}

/**
 * The owner's own arrangement of an audit's to-do list, saved on the audit record.
 * `order` lists check ids in the chosen order; `hidden` lists
 * tips left out of the report and the PDF.
 */
export interface TodoLayout {
  order: string[];
  hidden: string[];
}

const CHECK_ID_RE = /^\d{1,2}\.\d{1,2}$/;

/** Validate a layout sent by the browser. Returns null if it isn't a valid layout. */
export function parseTodoLayout(value: unknown): TodoLayout | null {
  if (!value || typeof value !== "object") return null;
  const { order, hidden } = value as { order?: unknown; hidden?: unknown };
  const ids = (v: unknown) => (Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === "string" && CHECK_ID_RE.test(x)) ? [...new Set(v as string[])] : null);
  const o = ids(order);
  const h = ids(hidden ?? []);
  return o && h ? { order: o, hidden: h } : null;
}

/** The tips that appear in the report and the PDF, in order. */
export function visibleTodo(items: TodoItem[]): TodoItem[] {
  return items.filter((i) => !i.hidden);
}

/** Plain-English explanations, shown the first time a term appears in the to-do list. */
export const GLOSSARY: { re: RegExp; entry: GlossaryEntry }[] = [
  { re: /\bschema( markup)?\b|\bJSON-LD\b/i, entry: { term: "Schema markup", question: "What's schema markup?", definition: "hidden code on your pages that labels your business, people and FAQs so machines understand them without guessing." } },
  { re: /\brobots\.txt\b/i, entry: { term: "robots.txt", question: "What's robots.txt?", definition: "a small file on your website that tells automated visitors which pages they may read." } },
  { re: /\bcrawlers?\b/i, entry: { term: "Crawler", question: "What's a crawler?", definition: "the automated program a search engine or AI company uses to read websites." } },
  { re: /\bnoindex\b/i, entry: { term: "noindex", question: "What's noindex?", definition: "a tag that tells search engines not to list a page." } },
  { re: /\bsameAs\b/, entry: { term: "sameAs", question: "What's sameAs?", definition: "links inside your schema markup that point to your official profiles elsewhere, such as LinkedIn or Companies House." } },
  { re: /\balt text\b|\balt=""/i, entry: { term: "Alt text", question: "What's alt text?", definition: "a short written description of an image, read by screen readers and crawlers instead of the picture." } },
  { re: /\blazy[- ]load/i, entry: { term: "Lazy-loading", question: "What's lazy-loading?", definition: "only loading an image when the visitor scrolls near it, so the top of the page appears faster." } },
  { re: /\bWebP\b|\bAVIF\b/, entry: { term: "WebP / AVIF", question: "What are WebP and AVIF?", definition: "modern image formats that are usually far smaller than JPEG or PNG at the same quality." } },
  { re: /\brender-blocking\b|\bblock the page from showing\b|\bdefer\b/i, entry: { term: "Render-blocking scripts", question: "What are render-blocking scripts?", definition: "code that stops the page appearing until it has downloaded; adding \"defer\" lets the page show first." } },
  { re: /\bJavaScript\b/, entry: { term: "JavaScript", question: "What's JavaScript?", definition: "code that runs in the visitor's browser. Many AI crawlers don't run it, so text it creates can be invisible to them." } },
  { re: /\bserver-side rendering\b|\bstatic generation\b/i, entry: { term: "Server-side rendering", question: "What's server-side rendering?", definition: "building each page's full text on the server, so it arrives ready to read." } },
  { re: /\bHTML\b/, entry: { term: "HTML", question: "What's HTML?", definition: "the code a web page is made of; it's what crawlers download and read." } },
  { re: /\bdateModified\b/, entry: { term: "dateModified", question: "What's dateModified?", definition: "a date in your schema markup saying when a page last changed." } },
  { re: /\btranscripts?\b/i, entry: { term: "Transcript", question: "What's a transcript?", definition: "a written version of everything said in a video." } },
  { re: /\bOAI-SearchBot\b|\bClaude-SearchBot\b|\bPerplexityBot\b|\bGPTBot\b/, entry: { term: "AI search vs training crawlers", question: "What's the difference between AI search and training crawlers?", definition: "search crawlers (e.g. OAI-SearchBot) fetch pages to answer live questions and cite you; training crawlers (e.g. GPTBot) collect text to train future models." } },
  { re: /\bFAQPage\b/, entry: { term: "FAQPage", question: "What's FAQPage?", definition: "the schema type that marks a page as questions and answers." } },
];

/** priority = impact × check weight × category weight ÷ effort */
export function priorityOf(impact: Impact, checkWeight: number, categoryWeight: number, effort: Effort): number {
  return (config.priority.impact[impact] * checkWeight * categoryWeight) / config.priority.effort[effort];
}

/**
 * The most technical fixes (code, markup and server work), most technical first. They lead the
 * list because they're the specialist work Kwez does; everything else follows.
 */
export const TECHNICAL_ORDER = [
  "2.12", // defer, fetchpriority, lazy-loading
  "2.11", // lazy-loading
  "1.5", // server-side rendering
  "5.3", // schema errors and sameAs
  "6.7", // Person schema: worksFor and sameAs
  "6.1", // Organization and Person schema
  "5.1", // schema markup
  "5.2", // schema types
  "2.2", // FAQ page with FAQPage schema
  "1.6", // crawler blocks
  "1.7", // AI crawler rules in robots.txt
  "1.1", // Googlebot access, noindex
  "2.10", // removing scripts
  "2.5", // file sizes
  "2.6", // heavy HTML
  "2.7", // FAQ page size
  "2.9", // WebP / AVIF images
  "1.4", // crawlable key facts
  "8.2", // dateModified and refreshing pages
];
const TECH_RANK = new Map(TECHNICAL_ORDER.map((id, i) => [id, i]));

/**
 * Build the to-do list. `ctx` (the client's site, services and town) personalises old audits'
 * fix text the same way new audits are written; new results are already tidy.
 */
export function buildTodo(results: CheckResult[], layout?: TodoLayout | null, ctx: FixContext = {}): TodoItem[] {
  const items: TodoItem[] = [];
  for (const r of results) {
    if (r.status !== "fail" && r.status !== "partial") continue;
    const meta = CHECK_BY_ID.get(r.id);
    if (!meta) continue;
    const cat = CATEGORY_BY_ID.get(meta.categoryId)!;
    items.push({
      checkId: r.id,
      categoryId: meta.categoryId,
      title: meta.todoTitle,
      why: meta.why,
      change: tidyFix(r.requiredChange || r.issue, ctx),
      pages: cleanPages(r.pages),
      status: r.status,
      impact: r.impact,
      effort: r.effort,
      tag: meta.fixTag === "kwez" ? "Kwez can fix this" : "DIY tweak",
      priority: priorityOf(r.impact, meta.weight, cat.weight, r.effort),
      explain: [],
      hidden: false,
    });
  }
  // One list: the most technical fixes first (in TECHNICAL_ORDER), then the other fixes Kwez
  // does, then the rest, each by priority. Priority already divides by effort, so quick wins rise.
  const tier = (t: TodoItem) => (TECH_RANK.has(t.checkId) ? 0 : t.tag === "Kwez can fix this" ? 1 : 2);
  const techRank = (t: TodoItem) => TECH_RANK.get(t.checkId) ?? 0;
  items.sort((a, b) => tier(a) - tier(b) || techRank(a) - techRank(b) || b.priority - a.priority || compareIds(a.checkId, b.checkId));

  const arranged = layout ? applyLayout(items, layout) : items;
  return withGlossary(arranged);
}

/**
 * Put tips in the owner's saved order and mark the hidden ones. Any tip the layout doesn't
 * mention keeps its default place after the ordered ones.
 */
export function applyLayout(items: TodoItem[], layout: TodoLayout): TodoItem[] {
  const pos = new Map(layout.order.map((id, i) => [id, i]));
  const hidden = new Set(layout.hidden);
  const rank = (t: TodoItem) => pos.get(t.checkId) ?? layout.order.length;
  return items
    .map((t, i) => ({ t: { ...t, hidden: hidden.has(t.checkId), explain: [] }, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t);
}

/** Explain each jargon term once, on the first shown tip (in display order) that uses it. */
export function withGlossary(items: TodoItem[]): TodoItem[] {
  const explained = new Set<string>();
  for (const item of items) {
    item.explain = [];
    if (item.hidden) continue;
    const text = `${item.title} ${item.why} ${item.change}`;
    for (const g of GLOSSARY) {
      if (explained.has(g.entry.term) || !g.re.test(text)) continue;
      explained.add(g.entry.term);
      item.explain.push(g.entry);
    }
  }
  return items;
}

function compareIds(a: string, b: string): number {
  const [a1, a2] = a.split(".").map(Number);
  const [b1, b2] = b.split(".").map(Number);
  return a1 - b1 || a2 - b2;
}
