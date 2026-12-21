import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyDesignDigest, buildDesignDigest, renderDesignDigestHtml } from "../src/ui/digest";
import { parseConfig } from "../src/ui/urlConfig";

function stubDocument(ids: string[]) {
  const elements = new Map<string, { id: string; hidden: boolean; textContent: string; className: string; classList: { add: (...c: string[]) => void; remove: (...c: string[]) => void; toggle: (c: string, force?: boolean) => void } }>();
  for (const id of ids) {
    const classSet = new Set<string>();
    elements.set(id, {
      id,
      hidden: true,
      textContent: "",
      className: "",
      classList: {
        add: (...names: string[]) => names.forEach((name) => classSet.add(name)),
        remove: (...names: string[]) => names.forEach((name) => classSet.delete(name)),
        toggle: (name: string, force?: boolean) => {
          if (force === true) classSet.add(name);
          else if (force === false) classSet.delete(name);
          else if (classSet.has(name)) classSet.delete(name);
          else classSet.add(name);
        },
      },
    });
  }
  return {
    elements,
    getElementById(id: string) {
      return elements.get(id) ?? null;
    },
    body: {
      classList: {
        toggle: () => undefined,
      },
    },
  };
}

describe("replay Design Digest", () => {
  it("builds Pass/Warn/Fail digest fields from a replay query", () => {
    const cfg = parseConfig(
      "?mode=replay&verdict=fail&layout=quadplane_vtol&twr=1.150&cg=loaded%20-2.1%25%20MAC&worst=Crosswind%20Gust%20Rejection%3A%20fail%20(1%2F4)&summary=Loaded%20CG%20is%20behind%20the%20neutral%20point.%20Hover%20gust%20recovery%20failed.",
    );
    const digest = buildDesignDigest(cfg);
    expect(digest.verdict).toBe("fail");
    expect(digest.verdictLabel).toBe("FAIL");
    expect(digest.thrustMargin).toMatch(/1\.15/);
    expect(digest.cgStatus).toMatch(/-2\.1%\s*MAC/);
    expect(digest.worstCase).toMatch(/Gust/i);
    expect(digest.takeaway).toMatch(/neutral point/i);
    expect(digest.takeaway.split(/(?<=\.)\s+/).filter(Boolean).length).toBeLessThanOrEqual(2);
  });

  it("falls back to thrust, layout CG, and summary when digest extras are absent", () => {
    const cfg = parseConfig("?mode=replay&verdict=warn&layout=quadrotor&twr=2.476&summary=quadrotor+verdict+warn%3A+Single-motor-out+survivability.");
    const digest = buildDesignDigest(cfg);
    expect(digest.verdict).toBe("warn");
    expect(digest.thrustMargin).toMatch(/2\.48/);
    expect(digest.cgStatus.toLowerCase()).toMatch(/quadrotor|n\/a|no wing/);
    expect(digest.worstCase.length).toBeGreaterThan(3);
    expect(digest.worstCase).not.toBe(digest.takeaway);
    expect(digest.takeaway).toMatch(/motor-out|survivability/i);
  });

  it("ignores a non-numeric twr query value instead of rendering NaN", () => {
    const cfg = parseConfig("?mode=replay&verdict=warn&layout=quadrotor&twr=abc&summary=thin+hover+margin");
    expect(cfg.twr).toBeUndefined();
    const digest = buildDesignDigest(cfg);
    expect(digest.thrustMargin).not.toMatch(/NaN/i);
    expect(digest.thrustMargin).toMatch(/hover T\/W/);
  });

  it("does not repeat the takeaway as the worst-case fallback when worst is omitted", () => {
    const digest = buildDesignDigest(
      parseConfig("?mode=replay&verdict=warn&layout=quadrotor&twr=2.476&summary=quadrotor+verdict+warn%3A+Single-motor-out+survivability."),
    );
    expect(digest.takeaway).toMatch(/Single-motor-out survivability/);
    expect(digest.worstCase).not.toBe(digest.takeaway);
    expect(digest.worstCase.toLowerCase()).toMatch(/not encoded|gust|fault/);
  });

  it("renders a non-scrolling digest HTML summary with verdict, margins, and takeaway", () => {
    const digest = buildDesignDigest(
      parseConfig("?mode=replay&verdict=pass&layout=hexrotor&twr=2.10&cg=n%2Fa&worst=4%2F4%20stress%20pass&summary=hexrotor%20clears%20hover%2C%20allocation%2C%20and%20stress%20checks."),
    );
    const html = renderDesignDigestHtml(digest);
    expect(html).toContain("PASS");
    expect(html).toMatch(/Thrust/i);
    expect(html).toMatch(/CG/i);
    expect(html).toMatch(/gust|fault|stress/i);
    expect(html).toContain(digest.takeaway);
    expect(html).toMatch(/design-digest|verdict-banner/);
  });

  it("writes digest text into the replay banner elements", () => {
    const doc = stubDocument([
      "verdict-banner",
      "verdict-title",
      "verdict-summary",
      "verdict-layout",
      "verdict-twr",
      "verdict-grade",
      "digest-thrust",
      "digest-cg",
      "digest-worst",
    ]);
    const cfg = parseConfig("?mode=replay&verdict=warn&layout=quadrotor&twr=1.82&summary=thin+hover+margin");
    applyDesignDigest(doc, cfg, true);
    expect(doc.elements.get("verdict-banner")?.hidden).toBe(false);
    expect(doc.elements.get("verdict-title")?.textContent).toMatch(/WARN/);
    expect(doc.elements.get("digest-thrust")?.textContent).toMatch(/1\.82/);
    expect(doc.elements.get("digest-cg")?.textContent?.length).toBeGreaterThan(1);
    expect(doc.elements.get("digest-worst")?.textContent?.length).toBeGreaterThan(1);
    expect(doc.elements.get("verdict-summary")?.textContent).toMatch(/thin hover margin/);
  });

  it("hides the digest outside replay mode and keeps banner markup in index.html", () => {
    const doc = stubDocument(["verdict-banner", "verdict-title", "verdict-summary", "digest-thrust", "digest-cg", "digest-worst"]);
    applyDesignDigest(doc, parseConfig(""), false);
    expect(doc.elements.get("verdict-banner")?.hidden).toBe(true);

    const html = readFileSync(join(process.cwd(), "index.html"), "utf8");
    expect(html).toMatch(/Design Digest/);
    expect(html).toContain('id="verdict-banner"');
    expect(html).toContain('id="digest-thrust"');
    expect(html).toContain('id="digest-cg"');
    expect(html).toContain('id="digest-worst"');
    expect(html).toContain('id="verdict-summary"');
  });
});
