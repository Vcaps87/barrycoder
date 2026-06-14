import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildEnvDoctorMarkdown, buildEnvDoctorReport } from "../src/features/envDoctor/envDoctor";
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

describe("buildEnvDoctorReport", () => {
  it("flags public secret-like variables and never exports values", () => {
    const report = buildEnvDoctorReport(loadFixture("vite-public-secret"));
    const markdown = buildEnvDoctorMarkdown(report);

    expect(report.findings.map((finding) => finding.title)).toEqual(
      expect.arrayContaining(["Likely secrets exposed to the browser", ".env.example may contain real values"]),
    );
    expect(report.variables.find((variable) => variable.name === "VITE_API_SECRET")?.status).toBe("warning");
    expect(markdown).toContain("VITE_API_SECRET");
    expect(markdown).not.toContain("real-looking-secret-value-12345");
    expect(markdown).not.toContain("https://example.com");
  });

  it("detects missing docs, duplicates, provider gaps and hard-coded local URLs", () => {
    const report = buildEnvDoctorReport(loadFixture("env-doctor-provider"));
    const titles = report.findings.map((finding) => finding.title);

    expect(titles).toEqual(expect.arrayContaining(["Referenced variables missing from .env.example"]));
    expect(titles).toEqual(expect.arrayContaining(["Duplicate environment variable names"]));
    expect(titles).toEqual(expect.arrayContaining(["Stripe environment variables need review"]));
    expect(titles).toEqual(expect.arrayContaining(["Hard-coded local or development URLs"]));
    expect(report.variables.find((variable) => variable.name === "VITE_API_URL")?.status).toBe("missing");
    expect(report.providers.find((provider) => provider.provider === "Stripe")?.status).toBe("review");
    expect(report.hardcodedUrls).toEqual(expect.arrayContaining([{ filePath: "src/App.tsx", line: 5, kind: "localhost" }]));
  });

  it("does not mark documented Next public variables as missing", () => {
    const report = buildEnvDoctorReport(loadFixture("healthy-next"));
    const markdown = buildEnvDoctorMarkdown(report);

    expect(report.variables.find((variable) => variable.name === "NEXT_PUBLIC_APP_URL")?.name).toBe("NEXT_PUBLIC_APP_URL");
    expect(report.counts.missing).toBe(0);
    expect(markdown).not.toContain("https://example.com");
  });
});
