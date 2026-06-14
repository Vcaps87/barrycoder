import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildProjectMap, buildProjectMapMarkdown } from "../src/features/projectMap/projectMap";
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

describe("buildProjectMap", () => {
  it("maps Next.js pages, API routes, env names and key files", () => {
    const map = buildProjectMap(loadFixture("healthy-next"));

    expect(map.detectedStack.framework).toBe("Next.js");
    expect(map.frontEndPages).toEqual(
      expect.arrayContaining([{ method: "PAGE", path: "/", filePath: "app/page.tsx" }]),
    );
    expect(map.backendRoutes).toEqual(
      expect.arrayContaining([{ method: "POST", path: "/api/report/create", filePath: "app/api/report/create/route.ts" }]),
    );
    expect(map.apiRouteFiles).toContain("app/api/report/create/route.ts");
    expect(map.environmentVariables).toContain("NEXT_PUBLIC_APP_URL");
    expect(map.importantConfigFiles.map((file) => file.path)).toEqual(expect.arrayContaining(["package.json", ".env.example"]));
    expect(map.entryPoints.map((file) => file.path)).toContain("app/page.tsx");
    expect(map.folderTree).toContain("- app");
  });

  it("detects service hints and exports a useful Markdown map", () => {
    const map = buildProjectMap(loadFixture("vite-public-secret"));
    const markdown = buildProjectMapMarkdown(map);

    expect(map.detectedStack.framework).toBe("React with Vite");
    expect(map.environmentVariables).toEqual(expect.arrayContaining(["VITE_API_SECRET", "VITE_PUBLIC_URL"]));
    expect(markdown).toContain("# Barry Coder Project Map");
    expect(markdown).toContain("## Environment Variable Names");
    expect(markdown).toContain("## Coding Assistant Brief");
    expect(markdown).not.toContain("real-looking-secret-value-12345");
  });

  it("maps Express routes and server entry points", () => {
    const map = buildProjectMap(loadFixture("localhost-route-mismatch"));

    expect(map.detectedStack.framework).toBe("React with Vite");
    expect(map.backendRoutes).toEqual(expect.arrayContaining([{ method: "POST", path: "/api/reports/create", filePath: "server.js" }]));
    expect(map.entryPoints.map((file) => file.path)).toContain("server.js");
    expect(map.architectureSummary).toContain("1 back-end/API route");
  });
});
