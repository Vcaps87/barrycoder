import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRouteCheckMarkdown, buildRouteCheckReport } from "../src/features/routeCheck/routeCheck";
import type { ProjectInput } from "../src/scanner/types";

const testDir = fileURLToPath(new URL(".", import.meta.url));
const fixturesDir = join(testDir, "fixtures");

function loadFixture(name: string): ProjectInput {
  const root = join(fixturesDir, name);
  const files: ProjectInput["files"] = [];

  function walk(directory: string) {
    for (const entry of readdirSync(directory)) {
      const fullPath = join(directory, entry);
      const stat = statSync(fullPath);

      if (stat.isDirectory()) {
        walk(fullPath);
        continue;
      }

      files.push({
        path: relative(root, fullPath).replace(/\\/g, "/"),
        size: stat.size,
        content: readFileSync(fullPath, "utf8"),
      });
    }
  }

  walk(root);

  return {
    name,
    files,
  };
}

describe("buildRouteCheckReport", () => {
  it("matches a healthy Next.js fetch call to its app API route", () => {
    const report = buildRouteCheckReport(loadFixture("healthy-next"));

    expect(report.counts.match).toBeGreaterThanOrEqual(1);
    expect(report.findings.find((finding) => finding.status === "match")?.summary).toContain("/api/report/create");
    expect(report.counts["possible-mismatch"]).toBe(0);
  });

  it("flags pluralisation route mismatches", () => {
    const report = buildRouteCheckReport(loadFixture("localhost-route-mismatch"));

    expect(report.findings.map((finding) => finding.status)).toContain("possible-mismatch");
    expect(report.findings.find((finding) => finding.status === "possible-mismatch")?.files).toEqual(
      expect.arrayContaining(["src/App.tsx", "server.js"]),
    );
  });

  it("flags method mismatches while matching route params and hard-coded base URLs", () => {
    const report = buildRouteCheckReport(loadFixture("route-check-method"));
    const markdown = buildRouteCheckMarkdown(report);

    expect(report.counts["method-mismatch"]).toBe(1);
    expect(report.counts.match).toBeGreaterThanOrEqual(1);
    expect(report.baseUrlWarnings).toEqual(
      expect.arrayContaining([{ filePath: "src/api.ts", line: 8, baseUrl: "http://localhost:3000", port: "3000" }]),
    );
    expect(markdown).toContain("# Barry Coder Route Check Report");
    expect(markdown).toContain("HTTP method mismatch");
  });
});
