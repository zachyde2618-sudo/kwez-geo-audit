import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHECKS } from "@/lib/checks/catalogue";
import { finaliseResult } from "@/lib/checks/registry";
import { CRITERIA } from "@/lib/llm/rubrics";
import { cleanPages, cleanPageUrl, dedupeSentences, isListingPage, pageLabel, tidyFix } from "@/lib/fixText";
import { buildTodo } from "@/lib/todo";
import type { CheckResult } from "@/lib/schemas/check";

const ERA = { site: "https://eraclinics.co.uk/", town: "Thame", services: ["laser hair removal", "HydraFacial", "anti-wrinkle injections", "Profhilo"] };
const OTHER_TRADES = /electric|EV charg|rewir|Leeds|Yorkshire|NICEIC|kitchen|boiler|plumb|installation|your trade|\bjobs\b/i;

describe("fix examples fit the client", () => {
  it("fills examples from the client's services and town", () => {
    expect(tidyFix(CRITERIA["2.3"].fix, ERA)).toBe("Rewrite FAQ questions in your customers' own words, including the service and the place, e.g. \"How much does laser hair removal cost in Thame?\"");
    expect(tidyFix(CRITERIA["1.2"].fix, ERA)).toContain("\"We offer laser hair removal, HydraFacial and anti-wrinkle injections to people in and around Thame\".");
    expect(tidyFix(CRITERIA["3.4"].fix, ERA)).toContain("\"How much does laser hair removal cost?\" instead of \"Prices\"");
  });

  it("drops an example when the client's details aren't known", () => {
    expect(tidyFix(CRITERIA["2.3"].fix, {})).toBe("Rewrite FAQ questions in your customers' own words, including the service and the place.");
    expect(tidyFix(CRITERIA["1.2"].fix, { services: ["dentistry"] })).toBe("On your homepage and About page, add one plain sentence that says what you do, who it's for and where.");
    expect(tidyFix(CRITERIA["7.5"].fix, {})).toBe("Publish something only you can: real local price ranges, data from your own work, or detailed expert guides answering specific customer questions.");
  });

  it("never mentions another industry in any fix, why or title, with or without client details", () => {
    for (const ctx of [ERA, {}]) {
      for (const c of Object.values(CRITERIA)) {
        const t = tidyFix(c.fix, ctx);
        expect(t, c.id).not.toMatch(OTHER_TRADES);
        expect(t, c.id).not.toMatch(/[{}[\]]/);
      }
    }
    for (const m of CHECKS) expect(`${m.todoTitle} ${m.why}`, m.id).not.toMatch(OTHER_TRADES);
  });

  it("has no other-industry examples in any check's fix text", () => {
    for (let n = 1; n <= 9; n++) {
      const src = readFileSync(join(process.cwd(), `src/lib/checks/cat${n}.ts`), "utf8");
      for (const line of src.split("\n").filter((l) => /requiredChange|^\s+"\d\.\d+": "/.test(l))) expect(line, `cat${n}`).not.toMatch(OTHER_TRADES);
    }
  });

  it("rewrites the old examples saved in earlier audits", () => {
    const old = "Rephrase content headings as the questions customers ask, e.g. \"How long does an EV charger installation take?\" instead of \"Installation\". Aim for at least one in five. Rephrase content headings as the questions customers ask, e.g. \"How long does an EV charger installation take?\" instead of \"Installation\".";
    expect(tidyFix(old, ERA)).toBe("Rephrase content headings as the questions customers ask, e.g. \"How much does laser hair removal cost?\" instead of \"Prices\". Aim for at least one in five.");
    const alt = 'Give every meaningful image a short, specific alt text (e.g. "Electrician fitting an EV charger in a Leeds driveway"), and use alt="" only for purely decorative images.';
    expect(tidyFix(alt, ERA)).not.toMatch(OTHER_TRADES);
    const stats = "Add relevant statistics with context, e.g. \"Most three-bedroom rewires we did in 2026 took 5–7 days\", and explain what they mean for the customer.";
    expect(tidyFix(stats, ERA)).toMatch(/helped with laser hair removal in \d{4}/);
    expect(tidyFix(stats, {})).toBe("Add relevant statistics with context, and explain what they mean for the customer.");
  });
});

describe("no repeated sentences", () => {
  it("removes exact and near repeats, keeping the fuller wording", () => {
    expect(dedupeSentences("Put each answer under its question. Put each answer under its question.")).toBe("Put each answer under its question.");
    expect(dedupeSentences("Add FAQ schema. Then publish it. Add FAQ schema to the page.")).toBe("Add FAQ schema to the page. Then publish it.");
  });
  it("doesn't split on e.g. or a question inside quotes", () => {
    const s = 'Ask questions, e.g. "How much does it cost?" instead of "Prices". Aim for one in five.';
    expect(dedupeSentences(s)).toBe(s);
  });
});

describe("page lists", () => {
  it("leaves out tag, category, archive and listing pages", () => {
    for (const u of ["https://eraclinics.co.uk/tag/non/", "https://x.co.uk/category/news/", "https://x.co.uk/author/emma/", "https://x.co.uk/2023/05/", "https://x.co.uk/blog/", "https://x.co.uk/blog/page/2/", "https://x.co.uk/?s=laser", "https://x.co.uk/feed/"]) {
      expect(isListingPage(u), u).toBe(true);
    }
    for (const u of ["https://eraclinics.co.uk/", "https://eraclinics.co.uk/book-now/", "https://x.co.uk/blog/laser-hair-removal-guide/", "https://x.co.uk/treatments/hifu/"]) {
      expect(isListingPage(u), u).toBe(false);
    }
  });

  it("follows Google redirect links to the real page and strips tracking", () => {
    expect(cleanPageUrl("https://www.google.com/goto?url=https%3A%2F%2Fwww.whatclinic.com%2Fbeauty-clinics%2Fuk%2Fthame%3Futm_source%3Dx&sa=D")).toBe("https://www.whatclinic.com/beauty-clinics/uk/thame");
    expect(cleanPageUrl("https://www.google.com/url?q=https://muddystilettos.co.uk/era/&sa=U&ved=abc")).toBe("https://muddystilettos.co.uk/era/");
    expect(cleanPageUrl("https://www.trustpilot.com/review/eraclinics.co.uk?page=2")).toBe("https://www.trustpilot.com/review/eraclinics.co.uk");
    expect(cleanPageUrl("https://eraclinics.co.uk/offers/?gclid=123&fbclid=456")).toBe("https://eraclinics.co.uk/offers/");
    expect(cleanPageUrl("https://www.google.com/search?q=era+clinic")).toBeNull();
    expect(cleanPageUrl("https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123")).toBeNull();
    expect(cleanPages(["https://eraclinics.co.uk/offers/?utm_source=a", "https://eraclinics.co.uk/offers/", "https://eraclinics.co.uk/tag/care/"])).toEqual(["https://eraclinics.co.uk/offers/"]);
  });

  it("shows readable labels: paths for the client's pages, site and path for others", () => {
    expect(pageLabel("https://eraclinics.co.uk/book-now/", ERA.site)).toBe("/book-now/");
    expect(pageLabel("https://www.eraclinics.co.uk/", ERA.site)).toBe("eraclinics.co.uk/");
    expect(pageLabel("https://www.trustpilot.com/review/eraclinics.co.uk", ERA.site)).toBe("trustpilot.com/review/eraclinics.co.uk");
    expect(pageLabel(`https://www.whatclinic.com/${"a".repeat(80)}`, ERA.site).length).toBeLessThanOrEqual(60);
  });
});

describe("applied everywhere", () => {
  it("new results are tidied when a check finishes", () => {
    const meta = CHECKS.find((c) => c.id === "3.4")!;
    const r = finaliseResult(meta, {
      status: "fail",
      evidence: [{ kind: "measurement", label: "x", value: "y" }],
      requiredChange: `${CRITERIA["3.4"].fix} ${CRITERIA["3.4"].fix}`,
      pages: ["https://eraclinics.co.uk/tag/non/", "https://eraclinics.co.uk/offers/"],
    }, ERA);
    expect(r.requiredChange).toBe("Rephrase content headings as the questions customers ask, e.g. \"How much does laser hair removal cost?\" instead of \"Prices\".");
    expect(r.pages).toEqual(["https://eraclinics.co.uk/offers/"]);
  });

  it("old saved results are tidied in the to-do list", () => {
    const old: CheckResult = { id: "2.3", status: "fail", evidence: [], issue: "x", requiredChange: "Rewrite FAQ questions in your customers' own words, including the service and the place, e.g. \"How much does it cost to rewire a house in Leeds?\"", effort: "Quick win", impact: "Medium", method: "llm", pages: ["https://www.google.com/goto?url=https://eraclinics.co.uk/faq/", "https://eraclinics.co.uk/tag/data/"], notes: [] };
    const [item] = buildTodo([old], null, ERA);
    expect(item.change).toBe("Rewrite FAQ questions in your customers' own words, including the service and the place, e.g. \"How much does laser hair removal cost in Thame?\"");
    expect(item.pages).toEqual(["https://eraclinics.co.uk/faq/"]);
  });
});

describe("crawling", () => {
  it("treats tag, author and archive pages as listing pages, so few are crawled", async () => {
    const { classifyRole } = await import("@/lib/crawler/extract");
    expect(classifyRole("https://eraclinics.co.uk/tag/non/")).toBe("blog");
    expect(classifyRole("https://x.co.uk/author/emma/")).toBe("blog");
    expect(classifyRole("https://x.co.uk/treatments/hifu/")).toBe("services");
  });
});
