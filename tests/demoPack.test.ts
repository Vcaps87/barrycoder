import { describe, expect, it } from "vitest";
import { buildBugBundleReport } from "../src/features/bugBundle/bugBundle";
import { createDemoProjectZipBlob, demoProjectFiles, demoProjectZipName } from "../src/features/demoPack/demoProjectZip";
import { buildEnvDoctorReport } from "../src/features/envDoctor/envDoctor";
import { buildProjectMap } from "../src/features/projectMap/projectMap";
import { buildRouteCheckReport } from "../src/features/routeCheck/routeCheck";
import { readZipProject } from "../src/scanner/fileReader";
import { scanProject } from "../src/scanner/scanProject";
import type { ProjectInput } from "../src/scanner/types";

function demoProject(): ProjectInput {
  return {
    name: "barry-coder-demo-project",
    files: demoProjectFiles.map((file) => ({
      path: file.path,
      content: file.content,
      size: file.content.length,
    })),
  };
}

describe("Barry demo project pack", () => {
  it("generates a downloadable ZIP that Barry can upload and scan", async () => {
    const blob = await createDemoProjectZipBlob();
    const file = new File([blob], demoProjectZipName, { type: "application/zip" });
    const project = await readZipProject(file);
    const errorFile = project.files.find((item) => item.path.endsWith("BUG-ERROR.txt"));

    const preflight = scanProject(project);
    const map = buildProjectMap(project);
    const env = buildEnvDoctorReport(project);
    const routes = buildRouteCheckReport(project);
    const bug = buildBugBundleReport({
      project,
      errorMessage: errorFile?.content ?? "",
      reproductionSteps: "Run the demo and click Create report.",
    });

    expect(project.name).toBe("barry-coder-demo-project");
    expect(project.files.map((fileInZip) => fileInZip.path)).toEqual(
      expect.arrayContaining([
        "barry-coder-demo-project/package.json",
        "barry-coder-demo-project/.env.example",
        "barry-coder-demo-project/src/lib/api.ts",
        "barry-coder-demo-project/BUG-ERROR.txt",
      ]),
    );
    expect(preflight.findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(["env-public-secret-name", "env-example-secret-values", "deploy-localhost", "routes-mismatch"]),
    );
    expect(map.backendRoutes.length).toBeGreaterThan(0);
    expect(env.findings.map((finding) => finding.title)).toEqual(
      expect.arrayContaining(["Likely secrets exposed to the browser", ".env.example may contain real values"]),
    );
    expect(routes.findings.some((finding) => finding.status !== "match")).toBe(true);
    expect(bug.likelyCauses.length).toBeGreaterThan(0);
  });

  it("contains intentional issues for every public tool", () => {
    const project = demoProject();
    const preflight = scanProject(project);
    const map = buildProjectMap(project);
    const env = buildEnvDoctorReport(project);
    const routes = buildRouteCheckReport(project);
    const bug = buildBugBundleReport({
      project,
      errorMessage: demoProjectFiles.find((file) => file.path.endsWith("BUG-ERROR.txt"))?.content ?? "",
      reproductionSteps: "Run the demo and click Create report.",
    });

    expect(preflight.findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(["env-public-secret-name", "env-example-secret-values", "deploy-localhost", "routes-mismatch"]),
    );
    expect(map.backendRoutes.length).toBeGreaterThan(0);
    expect(map.environmentVariables).toEqual(expect.arrayContaining(["VITE_API_URL", "VITE_API_SECRET"]));
    expect(env.findings.map((finding) => finding.title)).toEqual(
      expect.arrayContaining(["Likely secrets exposed to the browser", ".env.example may contain real values"]),
    );
    expect(routes.findings.some((finding) => finding.status !== "match")).toBe(true);
    expect(bug.likelyCauses.length).toBeGreaterThan(0);
    expect(bug.relevantFiles.map((file) => file.path)).toEqual(expect.arrayContaining(["barry-coder-demo-project/src/lib/api.ts"]));
  });
});
