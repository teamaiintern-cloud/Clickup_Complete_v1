/**
 * @jest-environment node
 */
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET as marketingRenderGet } from "@/app/api/marketing-render/[[...slug]]/route";
import { MARKETING_ALIASES, MARKETING_ROUTES, normalizeMarketingPath } from "@/lib/marketing-routes";
import { evaluateFormula } from "@/lib/collaboration/formula";

describe("Core Marketing, Route Security & Migration Integrity Integration", () => {
  it("decompresses .html.gz in memory and serves clean UTF-8 HTML without manual Content-Encoding", async () => {
    const gzAcceptReq = new NextRequest("http://localhost:3000/api/marketing-render", {
      headers: { "accept-encoding": "gzip, deflate, br, zstd" },
    });
    const rootRes = await marketingRenderGet(gzAcceptReq, { params: Promise.resolve({ slug: [] }) });
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("content-encoding")).toBeNull();
    expect(rootRes.headers.get("content-type")).toContain("text/html");
    const html = await rootRes.text();
    expect(html.trimStart().toLowerCase()).toMatch(/^<!doctype html>|^<html/);
    expect(html).not.toContain("\uFFFD");

    const pricingReq = new NextRequest("http://localhost:3000/api/marketing-render/pricing", {
      headers: { "accept-encoding": "gzip, deflate, br, zstd" },
    });
    const pricingRes = await marketingRenderGet(pricingReq, {
      params: Promise.resolve({ slug: ["pricing"] }),
    });
    expect(pricingRes.status).toBe(200);
    expect(pricingRes.headers.get("content-encoding")).toBeNull();
    const pricingHtml = await pricingRes.text();
    expect(pricingHtml.trimStart().toLowerCase()).toMatch(/^<!doctype html>|^<html/);
    expect(pricingHtml.toLowerCase()).toContain("clickup");
    expect(pricingHtml).not.toContain("\uFFFD");
  });

  it("rejects path traversal and unknown marketing slugs with HTTP 404", async () => {
    const traversalReq = new NextRequest("http://localhost:3000/api/marketing-render/..");
    const traversalRes = await marketingRenderGet(traversalReq, {
      params: Promise.resolve({ slug: ["..", "package.json"] }),
    });
    expect(traversalRes.status).toBe(404);

    const missingReq = new NextRequest("http://localhost:3000/api/marketing-render/__nonexistent__");
    const missingRes = await marketingRenderGet(missingReq, {
      params: Promise.resolve({ slug: ["__nonexistent__"] }),
    });
    expect(missingRes.status).toBe(404);
  });

  it("keeps all 52 SQL migrations present and ordered in supabase/migrations/", () => {
    const migrationsDir = path.resolve(process.cwd(), "supabase", "migrations");
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    expect(files.length).toBe(52);
    expect(files[0]).toBe("0001_schema.sql");
    expect(files[40]).toBe("0041_full_feature_repairs.sql");
    expect(files[files.length - 1]).toBe("0052_posts_meetings_and_brain_upgrades.sql");
  });

  it("ensures removed Labs and Pulse routes do not exist in app/(workspace)/[id]/", () => {
    const wsDir = path.resolve(process.cwd(), "app", "(workspace)", "[id]");
    expect(fs.existsSync(path.join(wsDir, "labs"))).toBe(false);
    expect(fs.existsSync(path.join(wsDir, "pulse"))).toBe(false);
  });

  it("preserves marketing route exclusions and formula evaluation integration", () => {
    expect(MARKETING_ROUTES.has(normalizeMarketingPath("/pricing/"))).toBe(true);
    expect(MARKETING_ALIASES.get("/enterprise")).toBe("/plans/enterprise");
    expect(MARKETING_ROUTES.has("/login")).toBe(false);
    expect(MARKETING_ROUTES.has("/signup")).toBe(false);
    expect(evaluateFormula("10 + 5 > 12", {})).toBe(true);
    expect(evaluateFormula("points * 2", { points: 4 })).toBe(8);
  });
});
