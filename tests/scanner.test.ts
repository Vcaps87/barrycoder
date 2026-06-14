import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { scanProject } from "../src/scanner/scanProject";
import type { ProjectInput } from "../src/scanner/types";
import { buildMarkdownReport } from "../src/services/export/markdown";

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

function ruleIds(report: ReturnType<typeof scanProject>) {
  return new Set(report.findings.map((finding) => finding.ruleId));
}

function finding(report: ReturnType<typeof scanProject>, ruleId: string) {
  return report.findings.find((item) => item.ruleId === ruleId);
}

describe("scanProject fixtures", () => {
  it("detects a healthy Next.js project and matches its API route", () => {
    const report = scanProject(loadFixture("healthy-next"));
    const rules = ruleIds(report);

    expect(report.detectedStack.framework).toBe("Next.js");
    expect(report.detectedStack.language).toBe("TypeScript");
    expect(rules).toContain("routes-match");
    expect(finding(report, "deploy-localhost")?.severity).toBe("pass");
    expect(report.readinessScore).toBeGreaterThanOrEqual(85);
  });

  it("flags public Vite variables that look like secrets without exporting the value", () => {
    const report = scanProject(loadFixture("vite-public-secret"));
    const markdown = buildMarkdownReport(report);

    expect(report.detectedStack.framework).toBe("React with Vite");
    expect(finding(report, "env-public-secret-name")?.severity).toBe("warning");
    expect(finding(report, "env-example-secret-values")?.severity).toBe("warning");
    expect(finding(report, "env-example-secret-values")?.safeDetails).toEqual([
      "Real-looking value names: VITE_API_SECRET, VITE_PUBLIC_URL",
    ]);
    expect(finding(report, "env-example-secret-values")?.lineReferences).toEqual(
      expect.arrayContaining([
        { filePath: "src/App.tsx", line: 1 },
        { filePath: ".env.example", line: 1 },
        { filePath: ".env.example", line: 2 },
      ]),
    );
    expect(markdown).toContain("VITE_API_SECRET");
    expect(markdown).toContain("VITE_PUBLIC_URL");
    expect(markdown).toContain("## Privacy Note");
    expect(markdown).toContain("## Priority Actions");
    expect(markdown).toContain("## Findings By Severity");
    expect(markdown).toContain("## Copy Into Coding Assistant");
    expect(markdown).toContain("Lines: src/App.tsx:1, .env.example:1, .env.example:2");
    expect(markdown).not.toContain("real-looking-secret-value-12345");
    expect(markdown).not.toContain("https://example.com");
  });

  it("flags Express projects with no production start script", () => {
    const report = scanProject(loadFixture("express-missing-start"));

    expect(report.detectedStack.framework).toBe("Node with Express");
    expect(finding(report, "setup-script-start")?.severity).toBe("review");
    expect(finding(report, "deploy-express-start")?.severity).toBe("warning");
  });

  it("flags localhost references and front-end/back-end route mismatches", () => {
    const report = scanProject(loadFixture("localhost-route-mismatch"));

    expect(finding(report, "deploy-localhost")?.severity).toBe("warning");
    expect(finding(report, "routes-mismatch")?.severity).toBe("warning");
    expect(finding(report, "routes-mismatch")?.filePaths).toEqual(
      expect.arrayContaining(["src/App.tsx", "server.js"]),
    );
  });
});
