import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBugBundleMarkdown, buildBugBundleReport } from "../src/features/bugBundle/bugBundle";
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

describe("buildBugBundleReport", () => {
  it("matches a route error to frontend and backend files", () => {
    const report = buildBugBundleReport({
      project: loadFixture("localhost-route-mismatch"),
      errorMessage: "AxiosError: Request failed with status code 404 at src/App.tsx:12:9",
      reproductionSteps: "Click the create report button.",
    });

    expect(report.detectedStack).toContain("React with Vite");
    expect(report.relevantFiles.map((file) => file.path)).toEqual(expect.arrayContaining(["src/App.tsx", "server.js"]));
    expect(report.likelyCauses.map((cause) => cause.title)).toContain("Frontend request and backend route may not line up");
    expect(report.debuggingOrder).toContain("Compare frontend request paths and methods with backend routes.");
  });

  it("extracts env names and useful scripts without exporting secret values", () => {
    const report = buildBugBundleReport({
      project: loadFixture("env-doctor-provider"),
      errorMessage: "Missing environment variable STRIPE_SECRET_KEY while creating checkout session",
    });
    const markdown = buildBugBundleMarkdown(report);

    expect(report.environmentVariables).toContain("STRIPE_SECRET_KEY");
    expect(report.likelyCauses.map((cause) => cause.title)).toContain("Environment variable is missing or misnamed");
    expect(report.relevantScripts.map((script) => script.name)).toEqual(expect.arrayContaining(["dev", "build"]));
    expect(markdown).toContain("## Copy Into Coding Assistant");
    expect(markdown).not.toContain("real-looking-secret-value");
  });

  it("creates a useful bundle from an error without a project upload", () => {
    const report = buildBugBundleReport({
      errorMessage: "TypeError: Cannot read properties of undefined (reading 'map')",
    });

    expect(report.projectName).toBe("Pasted error");
    expect(report.relevantFiles).toHaveLength(0);
    expect(report.likelyCauses.map((cause) => cause.title)).toContain("A value is missing before it is used");
    expect(report.assistantInstruction).toContain("No project files were uploaded or matched");
  });
});
