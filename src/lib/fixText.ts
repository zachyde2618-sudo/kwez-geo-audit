/**
 * Client-facing tidying for the "Recommended fixes" text and page lists, so every report reads
 * as written for that client:
 *  - example text is filled in from the client's own services and town, or left out
 *    (no examples from other industries, ever)
 *  - a sentence never appears twice (A+L checks join an automated and an AI fix)
 *  - "Pages" lists skip tag, category, archive and other listing pages
 *  - redirect and tracking links become the real, readable address, or are dropped
 *
 * Fix templates may use:
 *   {{ … }}      an optional example: dropped whole if any placeholder inside it is unknown
 *   {service}    the client's first service, {Service} the same with a capital letter
 *   {services}   up to three services as "a, b and c"
 *   {town}       the client's town
 *   {year}       the current year (always known)
 */

export interface FixContext {
  /** The audited site's address, used to show its own pages as short paths. */
  site?: string;
  town?: string;
  services?: string[];
}

/** The details a fix can be personalised with, from the audit form. */
export function fixContextOf(input: { url?: string; town?: string; services?: string[] } | undefined): FixContext {
  return { site: input?.url, town: input?.town, services: input?.services };
}

/** Old example wording saved in earlier audits, rewritten when those reports are shown. */
const LEGACY: [string | RegExp, string][] = [
  [/, e\.g\. "We're NICEIC-registered electricians[^"]*"/, '{{, e.g. "We offer {services} to people in and around {town}"}}.'],
  [/, e\.g\. "How long does an EV charger installation take\?" instead of "Installation"\./, '{{, e.g. "How much does {service} cost?" instead of "Prices"}}.'],
  [/, e\.g\. "How much does it cost to rewire a house in Leeds\?"/, '{{, e.g. "How much does {service} cost in {town}?"}}'],
  [/ \(e\.g\. "Electrician fitting an EV charger in a Leeds driveway"\),/, " that says what it shows (the service, the people and the place),"],
  [/, e\.g\. "Most three-bedroom rewires we did in 2026 took 5–7 days",/, "{{, e.g. how many people you helped with {service} in {year} and the typical cost or timescale}},"],
  [/, e\.g\. "\(our 412 installations, Jan–Dec 2026\)"/, ', e.g. "(from our own records: 412 customers, Jan–Dec {year})"'],
  [/ from your own work, e\.g\. average job costs, times or common faults across your jobs,/, " from your own work{{, e.g. typical prices, timescales or results for {service} across your customers}},"],
  [/: from your own jobs, quotes, customer surveys or measurements\./, ": from your own records, bookings, customer surveys or measurements."],
  [/: real local price ranges, data from your jobs,/, ": real local price ranges{{ for {service} in {town}}}, data from your own work,"],
  [/trends from your own jobs\./, "trends from your own work."],
  [/mention the job, the town and the result/, "mention the service they had, the town and the result"],
  [/, and "best X in \[town\]"\./, ', and who\'s best locally{{, e.g. "Where\'s the best place for {service} in {town}?"}}'],
  [/\btrade publications\b/g, "industry publications"],
  [/\btrade associations\b/g, "industry associations"],
  [/\btrade body membership\b/g, "professional or industry body membership"],
  [/\b(for|in) your trade\b/g, "$1 your industry"],
];

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Service names mid-sentence: "Laser hair removal" → "laser hair removal", but brands keep their capitals. */
function midSentence(s: string): string {
  const t = s.trim();
  const words = t.split(/\s+/);
  if (words.length > 1 && /^[A-Z][a-z]+$/.test(words[0]) && words.slice(1).every((w) => w === w.toLowerCase())) return t.charAt(0).toLowerCase() + t.slice(1);
  return t;
}

function joinList(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function values(ctx: FixContext): Record<string, string> {
  const services = (ctx.services ?? []).map(midSentence).filter((s) => s && s.length <= 60);
  return {
    service: services[0] ?? "",
    Service: services[0] ? titleCase(services[0]) : "",
    services: joinList(services.slice(0, 3)),
    town: (ctx.town ?? "").trim(),
    year: String(new Date().getFullYear()),
  };
}

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m));

/** Fill placeholders; drop any optional example whose details aren't known for this client. */
export function fillTemplate(text: string, ctx: FixContext): string {
  const v = values(ctx);
  let out = text.replace(/\{\{((?:[^{}]|\{\w+\})*)\}\}/g, (_, inner: string) => {
    const keys = [...inner.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    return keys.every((k) => v[k]) ? fill(inner, v) : "";
  });
  out = fill(out, v).replace(/\{\w+\}/g, "");
  return out.replace(/\s+([,.])/g, "$1").replace(/,\s*\./g, ".").replace(/\s{2,}/g, " ").trim();
}

const PROTECT = /\b(e\.g|i\.e|etc|approx|incl|vs|no)\./gi;

/** Split text into sentences without breaking on "e.g." or on a question mark inside quotes. */
export function sentences(text: string): string[] {
  const guarded = text.replace(PROTECT, (m) => m.replace(/\./g, "\u0000"));
  return guarded
    .split(/(?<=[.!?]["”’)]?)\s+(?=["“(]?[A-Z])/)
    .map((s) => s.replace(/\u0000/g, ".").trim())
    .filter(Boolean);
}

const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2));

/** True when two sentences say the same thing (most of the shorter one's words are in the other). */
function sameSentence(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return a.trim() === b.trim();
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.min(wa.size, wb.size) >= 0.7;
}

/** Remove repeated or near-repeated sentences, keeping the fuller wording in the first one's place. */
export function dedupeSentences(text: string): string {
  const kept: string[] = [];
  for (const s of sentences(text)) {
    const i = kept.findIndex((k) => sameSentence(k, s));
    if (i < 0) kept.push(s);
    else if (s.length > kept[i].length) kept[i] = s;
  }
  return kept.join(" ");
}

/** The client-facing version of a fix: legacy examples rewritten, placeholders filled, no repeats. */
export function tidyFix(text: string, ctx: FixContext): string {
  if (!text) return text;
  let t = text;
  for (const [from, to] of LEGACY) t = t.replace(typeof from === "string" ? from : new RegExp(from.source, "g"), to);
  t = dedupeSentences(fillTemplate(t, ctx));
  if (t && !/[.!?]["”’)]?$/.test(t)) t += ".";
  return t;
}

// ── Page links ───────────────────────────────────────────────────────────────

const TRACKING = /^(utm_\w+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|yclid|igshid|mc_cid|mc_eid|_ga|_gl|srsltid|gad_source|gad_campaignid|ref_src|si|spm|trk|share|page)$/i;
const REDIRECT_PARAMS = ["url", "q", "u", "adurl", "dest", "destination", "target", "to", "redirect", "redirect_url", "link"];

/** Hosts that only bounce visitors on to another address. */
function isRedirector(u: URL): boolean {
  const h = u.hostname.toLowerCase();
  if (/(^|\.)google\.[a-z.]+$/.test(h) && /^\/(url|goto|aclk|imgres|search|interstitial|travel\/clk)\b/.test(u.pathname)) return true;
  if (/(^|\.)(googleadservices|doubleclick|googlesyndication)\.(com|net)$/.test(h)) return true;
  if (h === "vertexaisearch.cloud.google.com") return true;
  if (/^(l|lm)\.facebook\.com$|^l\.instagram\.com$|^t\.co$|^lnkd\.in$|^out\.reddit\.com$/.test(h)) return true;
  if (/(^|\.)bing\.com$/.test(h) && /^\/(ck|aclk)\b/.test(u.pathname)) return true;
  if (/(^|\.)linkedin\.com$/.test(h) && u.pathname.startsWith("/redir")) return true;
  return false;
}

/** Follow a redirect link to the address it points at, or null if it can't be read. */
function unwrap(u: URL): URL | null {
  for (const p of REDIRECT_PARAMS) {
    const v = u.searchParams.get(p);
    if (v && /^https?:\/\//i.test(v)) {
      try {
        return new URL(v);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Tag, category, author, date-archive, search, feed and paginated listing pages, and blog or
 * news indexes: pages that only list other pages, so they make poor examples to fix.
 */
export function isListingPage(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const p = u.pathname.toLowerCase().replace(/\/+$/, "");
  if (/\/(tags?|categor(y|ies)|topics?|labels?|authors?|archives?|feed|rss|search)(\/|$)/.test(p)) return true;
  if (/\/page\/\d+$/.test(p)) return true;
  if (/^\/(blog|news|articles|insights|journal|posts)(\/(19|20)\d{2}(\/\d{1,2}){0,2})?$/.test(p)) return true;
  if (/^\/(19|20)\d{2}(\/\d{1,2}){0,2}$/.test(p)) return true;
  if (u.searchParams.has("s") || u.searchParams.has("tag") || u.searchParams.has("cat")) return true;
  return false;
}

/** The clean address for a page link: redirects followed, tracking removed. Null if it should be dropped. */
export function cleanPageUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  for (let i = 0; i < 3 && isRedirector(u); i++) {
    const next = unwrap(u);
    if (!next) return null;
    u = next;
  }
  if (isRedirector(u) || (u.protocol !== "https:" && u.protocol !== "http:")) return null;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = "";
  const out = u.toString();
  if (out.length > 300 || isListingPage(out)) return null;
  return out;
}

/** Clean and de-duplicate the pages a fix points to. */
export function cleanPages(pages: string[]): string[] {
  const out: string[] = [];
  for (const p of pages) {
    const c = cleanPageUrl(p);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

const hostOf = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * A short, readable label for a page link: the path for the audited site's own pages
 * ("/book-now/"), the site name and path for anyone else's ("trustpilot.com/review/…"),
 * shortened when long.
 */
export function pageLabel(url: string, site?: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  let own = false;
  if (site) {
    try {
      own = hostOf(new URL(site).hostname) === hostOf(u.hostname);
    } catch {
      own = false;
    }
  }
  const path = decodeSafe(u.pathname);
  const query = u.search.length > 1 && u.search.length <= 25 ? decodeSafe(u.search) : "";
  if (own) return path === "/" && !query ? `${hostOf(u.hostname)}/` : shorten(path + query, 60);
  return shorten(hostOf(u.hostname) + (path === "/" ? "" : path) + query, 60);
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function shorten(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).replace(/[/?&=-]+$/, "")}…`;
}

/**
 * Tidy saved check results for display: audits run before these rules were added still show
 * client-ready fixes and page lists. (New audits are tidied when each check finishes.)
 */
export function tidyResults<T extends { requiredChange: string; pages: string[] }>(results: T[], ctx: FixContext): T[] {
  return results.map((r) => ({ ...r, requiredChange: tidyFix(r.requiredChange, ctx), pages: cleanPages(r.pages) }));
}
