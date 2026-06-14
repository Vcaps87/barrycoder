import type { ProjectFile, ProjectInput } from "../../scanner/types";

export type RouteSource = "fetch" | "axios" | "express" | "next-app" | "next-pages";
export type RouteStatus = "match" | "method-mismatch" | "possible-mismatch" | "frontend-only" | "backend-only" | "review";

export type FrontendCall = {
  method: string;
  path: string;
  filePath: string;
  line: number;
  source: RouteSource;
  baseUrl?: string;
  port?: string;
};

export type BackendRoute = {
  method: string;
  path: string;
  filePath: string;
  line: number;
  source: RouteSource;
};

export type RouteFinding = {
  status: RouteStatus;
  title: string;
  summary: string;
  action: string;
  frontend?: FrontendCall;
  backend?: BackendRoute;
  files: string[];
};

export type RouteCheckReport = {
  projectName: string;
  scanTime: string;
  frontendCalls: FrontendCall[];
  backendRoutes: BackendRoute[];
  findings: RouteFinding[];
  counts: Record<RouteStatus, number>;
  baseUrlWarnings: Array<{ filePath: string; line: number; baseUrl: string; port?: string }>;
  summary: string;
};

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

function isSourceFile(path: string) {
  return sourceExtensions.some((extension) => path.toLowerCase().endsWith(extension));
}

function lineForIndex(content: string, index: number) {
  return content.slice(0, index).split(/\r?\n/).length;
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

function stripQuery(path: string) {
  return path.split("?")[0].replace(/\/+$/, "") || "/";
}

function extractPath(value: string) {
  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      const url = new URL(value);
      return {
        path: stripQuery(url.pathname),
        baseUrl: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ""}`,
        port: url.port || undefined,
      };
    } catch {
      return { path: stripQuery(value) };
    }
  }

  return { path: stripQuery(value) };
}

function normalizeRoute(path: string) {
  const cleaned = stripQuery(path)
    .replace(/\[(.+?)\]/g, ":$1")
    .replace(/\/+/g, "/");

  return cleaned
    .split("/")
    .filter(Boolean)
    .map((segment) => (/^:\w+$/.test(segment) || /^\d+$/.test(segment) || /^[a-f0-9-]{8,}$/i.test(segment) ? ":param" : segment))
    .join("/");
}

function withoutApiPrefix(path: string) {
  return normalizeRoute(path).replace(/^api\//, "");
}

function routeDistance(a: string, b: string) {
  const left = normalizeRoute(a).split("/");
  const right = normalizeRoute(b).split("/");
  const max = Math.max(left.length, right.length);
  let diff = Math.abs(left.length - right.length);

  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index] !== right[index]) {
      const singular = left[index].replace(/s$/, "") === right[index].replace(/s$/, "");
      diff += singular ? 0.35 : 1;
    }
  }

  return max ? diff / max : 0;
}

function methodsCompatible(frontend: string, backend: string) {
  return backend === "ANY" || frontend === backend;
}

function extractFrontendCalls(files: ProjectFile[]) {
  const calls: FrontendCall[] = [];
  const fetchPattern = /fetch\(\s*["'`](https?:\/\/[^"'`]+|\/[^"'`]+)["'`](?:\s*,\s*\{(?<options>[\s\S]*?)\})?/g;
  const axiosPattern = /axios\.(get|post|put|patch|delete)\(\s*["'`](https?:\/\/[^"'`]+|\/[^"'`]+)["'`]/g;
  const axiosConfigPattern = /axios\(\s*\{(?<body>[\s\S]*?)\}\s*\)/g;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(fetchPattern)) {
      const extracted = extractPath(match[1]);
      const methodMatch = match.groups?.options?.match(/method:\s*["'`](\w+)["'`]/i);
      calls.push({
        filePath: file.path,
        line: lineForIndex(file.content, match.index ?? 0),
        method: (methodMatch?.[1] ?? "GET").toUpperCase(),
        path: extracted.path,
        source: "fetch",
        baseUrl: extracted.baseUrl,
        port: extracted.port,
      });
    }

    for (const match of file.content.matchAll(axiosPattern)) {
      const extracted = extractPath(match[2]);
      calls.push({
        filePath: file.path,
        line: lineForIndex(file.content, match.index ?? 0),
        method: match[1].toUpperCase(),
        path: extracted.path,
        source: "axios",
        baseUrl: extracted.baseUrl,
        port: extracted.port,
      });
    }

    for (const match of file.content.matchAll(axiosConfigPattern)) {
      const body = match.groups?.body ?? "";
      const urlMatch = body.match(/url:\s*["'`](https?:\/\/[^"'`]+|\/[^"'`]+)["'`]/);
      if (!urlMatch) {
        continue;
      }
      const extracted = extractPath(urlMatch[1]);
      const methodMatch = body.match(/method:\s*["'`](\w+)["'`]/i);
      calls.push({
        filePath: file.path,
        line: lineForIndex(file.content, match.index ?? 0),
        method: (methodMatch?.[1] ?? "GET").toUpperCase(),
        path: extracted.path,
        source: "axios",
        baseUrl: extracted.baseUrl,
        port: extracted.port,
      });
    }
  }

  return calls.filter((call) => call.path.startsWith("/"));
}

function extractBackendRoutes(files: ProjectFile[]) {
  const routes: BackendRoute[] = [];
  const expressPattern = /\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]+)["'`]/g;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(expressPattern)) {
      routes.push({
        filePath: file.path,
        line: lineForIndex(file.content, match.index ?? 0),
        method: match[1].toUpperCase(),
        path: stripQuery(match[2]),
        source: "express",
      });
    }

    const nextRoute = file.path.match(/app\/api\/(.+)\/route\.(ts|js)$/i);
    if (nextRoute) {
      const routePath = `/api/${nextRoute[1].replace(/\[(.+?)\]/g, ":$1")}`;
      const methods = [...file.content.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)/g)].map(
        (methodMatch) => methodMatch[1],
      );
      for (const method of methods.length ? methods : ["GET"]) {
        routes.push({
          filePath: file.path,
          line: 1,
          method,
          path: stripQuery(routePath),
          source: "next-app",
        });
      }
    }

    const pagesApiRoute = file.path.match(/pages\/api\/(.+)\.(ts|js)$/i);
    if (pagesApiRoute) {
      routes.push({
        filePath: file.path,
        line: 1,
        method: "ANY",
        path: stripQuery(`/api/${pagesApiRoute[1].replace(/\[(.+?)\]/g, ":$1")}`),
        source: "next-pages",
      });
    }
  }

  return routes;
}

function bestPathCandidate(call: FrontendCall, routes: BackendRoute[]) {
  return routes
    .map((route) => {
      const sameNoApi = withoutApiPrefix(call.path) === withoutApiPrefix(route.path);
      const distance = sameNoApi ? 0.08 : routeDistance(call.path, route.path);
      return { route, distance };
    })
    .sort((a, b) => a.distance - b.distance)[0];
}

function addFinding(findings: RouteFinding[], finding: RouteFinding) {
  findings.push({ ...finding, files: unique(finding.files) });
}

function buildFindings(frontendCalls: FrontendCall[], backendRoutes: BackendRoute[], baseUrlWarnings: RouteCheckReport["baseUrlWarnings"]) {
  const findings: RouteFinding[] = [];
  const matchedBackend = new Set<BackendRoute>();

  for (const call of frontendCalls) {
    const exactPathRoutes = backendRoutes.filter((route) => normalizeRoute(route.path) === normalizeRoute(call.path));
    const exactMethod = exactPathRoutes.find((route) => methodsCompatible(call.method, route.method));

    if (exactMethod) {
      matchedBackend.add(exactMethod);
      addFinding(findings, {
        status: "match",
        title: "Route call matches backend route",
        summary: `${call.method} ${call.path} matches ${exactMethod.method} ${exactMethod.path}.`,
        action: "No action needed.",
        frontend: call,
        backend: exactMethod,
        files: [call.filePath, exactMethod.filePath],
      });
      continue;
    }

    if (exactPathRoutes.length) {
      const route = exactPathRoutes[0];
      matchedBackend.add(route);
      addFinding(findings, {
        status: "method-mismatch",
        title: "HTTP method mismatch",
        summary: `Frontend calls ${call.method} ${call.path}, but backend route uses ${route.method}.`,
        action: "Align the frontend method with the backend handler, or add the missing backend method.",
        frontend: call,
        backend: route,
        files: [call.filePath, route.filePath],
      });
      continue;
    }

    const candidate = bestPathCandidate(call, backendRoutes);
    if (candidate && candidate.distance <= 0.45) {
      matchedBackend.add(candidate.route);
      addFinding(findings, {
        status: "possible-mismatch",
        title: "Possible route mismatch",
        summary: `Frontend calls ${call.method} ${call.path}, while the closest backend route is ${candidate.route.method} ${candidate.route.path}.`,
        action: "Review the route spelling, pluralisation, API prefix and method before deploying.",
        frontend: call,
        backend: candidate.route,
        files: [call.filePath, candidate.route.filePath],
      });
      continue;
    }

    addFinding(findings, {
      status: "frontend-only",
      title: "Frontend call has no detected backend route",
      summary: `Barry could not match ${call.method} ${call.path} to a backend or API route.`,
      action: "Confirm the route exists, is provided by an external API, or is generated outside the scanned project.",
      frontend: call,
      files: [call.filePath],
    });
  }

  for (const route of backendRoutes) {
    if (matchedBackend.has(route)) {
      continue;
    }

    addFinding(findings, {
      status: "backend-only",
      title: "Backend route has no detected frontend caller",
      summary: `${route.method} ${route.path} exists, but Barry did not detect a matching frontend call.`,
      action: "This may be intentional. If it is meant to be used by the UI, confirm the frontend calls it.",
      backend: route,
      files: [route.filePath],
    });
  }

  for (const warning of baseUrlWarnings) {
    addFinding(findings, {
      status: "review",
      title: "Hard-coded base URL or port",
      summary: `A frontend request uses a hard-coded base URL${warning.port ? ` on port ${warning.port}` : ""}.`,
      action: "Move environment-specific base URLs into documented environment variables.",
      files: [warning.filePath],
    });
  }

  return findings;
}

function statusRank(status: RouteStatus) {
  return { "method-mismatch": 6, "possible-mismatch": 5, "frontend-only": 4, review: 3, "backend-only": 2, match: 1 }[
    status
  ];
}

export function buildRouteCheckReport(project: ProjectInput): RouteCheckReport {
  const frontendCalls = extractFrontendCalls(project.files);
  const backendRoutes = extractBackendRoutes(project.files);
  const baseUrlWarnings = frontendCalls
    .filter((call) => call.baseUrl && (/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(call.baseUrl) || call.port))
    .map((call) => ({ filePath: call.filePath, line: call.line, baseUrl: call.baseUrl!, port: call.port }));
  const findings = buildFindings(frontendCalls, backendRoutes, baseUrlWarnings).sort(
    (a, b) => statusRank(b.status) - statusRank(a.status) || a.title.localeCompare(b.title),
  );
  const counts: Record<RouteStatus, number> = {
    match: 0,
    "method-mismatch": 0,
    "possible-mismatch": 0,
    "frontend-only": 0,
    "backend-only": 0,
    review: 0,
  };

  for (const finding of findings) {
    counts[finding.status] += 1;
  }

  const riskyCount = counts["method-mismatch"] + counts["possible-mismatch"] + counts["frontend-only"];

  return {
    projectName: project.name,
    scanTime: new Date().toISOString(),
    frontendCalls,
    backendRoutes,
    findings,
    counts,
    baseUrlWarnings,
    summary: riskyCount
      ? `Barry found ${riskyCount} route wiring issue${riskyCount === 1 ? "" : "s"} to review before shipping.`
      : "Barry did not find frontend/backend route mismatches in this scan.",
  };
}

function routeRef(route?: FrontendCall | BackendRoute) {
  return route ? `${route.method} ${route.path} (${route.filePath}:${route.line})` : "None";
}

export function buildRouteCheckMarkdown(report: RouteCheckReport) {
  return `# Barry Coder Route Check Report

## Summary

- Project: ${report.projectName}
- Generated: ${new Date(report.scanTime).toLocaleString()}
- Front-end calls detected: ${report.frontendCalls.length}
- Back-end routes detected: ${report.backendRoutes.length}
- Matches: ${report.counts.match}
- Method mismatches: ${report.counts["method-mismatch"]}
- Possible mismatches: ${report.counts["possible-mismatch"]}
- Front-end only: ${report.counts["frontend-only"]}
- Back-end only: ${report.counts["backend-only"]}

${report.summary}

## Findings

${
  report.findings.length
    ? report.findings
        .map(
          (finding) => `### ${finding.title}

Status: ${finding.status}
Front end: ${routeRef(finding.frontend)}
Back end: ${routeRef(finding.backend)}
Files: ${finding.files.join(", ") || "Project-wide"}

${finding.summary}

Suggested action:
${finding.action}`,
        )
        .join("\n\n")
    : "No route findings detected."
}

## Front-end Calls

${report.frontendCalls.length ? report.frontendCalls.map((call) => `- ${routeRef(call)} via ${call.source}`).join("\n") : "- None detected"}

## Back-end Routes

${report.backendRoutes.length ? report.backendRoutes.map((route) => `- ${routeRef(route)} via ${route.source}`).join("\n") : "- None detected"}

## Coding Assistant Brief

Review the possible mismatches and method mismatches first. Keep changes focused on the listed route files and callers unless you explain why more context is needed. Preserve unrelated app behaviour.`;
}

export function downloadRouteCheckMarkdown(report: RouteCheckReport) {
  const blob = new Blob([buildRouteCheckMarkdown(report)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.projectName || "barry-coder"}-route-check-report.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
