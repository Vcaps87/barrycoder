import { scanProject } from "../../scanner/scanProject";
import type { ProjectFile, ProjectInput } from "../../scanner/types";

export type ProjectMapRoute = {
  method: string;
  path: string;
  filePath: string;
};

export type ProjectMapKeyFile = {
  path: string;
  reason: string;
};

export type ProjectMap = {
  projectName: string;
  fileCount: number;
  scanTime: string;
  detectedStack: {
    framework: string;
    runtime: string;
    language: string;
    confidence: string;
  };
  frontEndPages: ProjectMapRoute[];
  backendRoutes: ProjectMapRoute[];
  apiRouteFiles: string[];
  externalServices: string[];
  environmentVariables: string[];
  importantConfigFiles: ProjectMapKeyFile[];
  entryPoints: ProjectMapKeyFile[];
  folderTree: string;
  architectureSummary: string;
};

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

function isSourceFile(path: string) {
  return sourceExtensions.some((extension) => path.toLowerCase().endsWith(extension));
}

function unique(values: string[]) {
  return [...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function parsePackageJson(files: ProjectFile[]) {
  const packageFile = files.find((file) => file.path.toLowerCase().endsWith("package.json"));
  if (!packageFile) {
    return null;
  }

  try {
    return JSON.parse(packageFile.content) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
  } catch {
    return null;
  }
}

function routeFromSegments(segments: string[]) {
  const route = segments
    .filter((segment) => !["app", "pages", "src"].includes(segment))
    .map((segment) => segment.replace(/\[(.+?)\]/g, ":$1"))
    .join("/");

  return route ? `/${route}` : "/";
}

function pageRouteForFile(path: string) {
  const withoutExtension = path.replace(/\.(tsx|ts|jsx|js|mdx)$/i, "");
  const segments = withoutExtension.split("/");

  if (/\/page$/i.test(withoutExtension) || withoutExtension.toLowerCase() === "app/page") {
    return routeFromSegments(segments.slice(0, -1));
  }

  const pagesIndex = segments.findIndex((segment) => segment === "pages");
  if (pagesIndex >= 0 && !segments.includes("api")) {
    const pageSegments = segments.slice(pagesIndex + 1);
    const cleaned = pageSegments[pageSegments.length - 1] === "index" ? pageSegments.slice(0, -1) : pageSegments;
    return routeFromSegments(cleaned);
  }

  const srcPagesIndex = segments.findIndex((segment, index) => segment === "pages" && segments[index - 1] === "src");
  if (srcPagesIndex >= 0) {
    const pageSegments = segments.slice(srcPagesIndex + 1);
    const cleaned = pageSegments[pageSegments.length - 1] === "index" ? pageSegments.slice(0, -1) : pageSegments;
    return routeFromSegments(cleaned);
  }

  return null;
}

function extractFrontEndPages(files: ProjectFile[]) {
  const pages: ProjectMapRoute[] = [];

  for (const file of files) {
    const route = pageRouteForFile(file.path);
    if (route) {
      pages.push({ method: "PAGE", path: route, filePath: file.path });
    }
  }

  if (!pages.length) {
    for (const file of files.filter((item) => /src\/App\.(tsx|ts|jsx|js)$/i.test(item.path))) {
      pages.push({ method: "APP", path: "/", filePath: file.path });
    }
  }

  return pages;
}

function extractBackendRoutes(files: ProjectFile[]) {
  const routes: ProjectMapRoute[] = [];
  const expressPattern = /\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]+)["'`]/gms;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(expressPattern)) {
      routes.push({ filePath: file.path, method: match[1].toUpperCase(), path: match[2] });
    }

    const nextRoute = file.path.match(/app\/api\/(.+)\/route\.(ts|js)$/i);
    if (nextRoute) {
      const routePath = `/api/${nextRoute[1].replace(/\[(.+?)\]/g, ":$1")}`;
      const methods = [...file.content.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)/g)].map(
        (match) => match[1],
      );
      for (const method of methods.length ? methods : ["GET"]) {
        routes.push({ filePath: file.path, method, path: routePath });
      }
    }

    const pagesApiRoute = file.path.match(/pages\/api\/(.+)\.(ts|js)$/i);
    if (pagesApiRoute) {
      routes.push({ filePath: file.path, method: "ANY", path: `/api/${pagesApiRoute[1]}` });
    }
  }

  return routes;
}

function extractEnvironmentVariables(files: ProjectFile[]) {
  const names: string[] = [];
  const envPattern = /(?:process\.env\.|import\.meta\.env\.)([A-Z0-9_]+)/g;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(envPattern)) {
      names.push(match[1]);
    }
  }

  for (const file of files.filter((item) => item.path.toLowerCase().endsWith(".env.example"))) {
    for (const line of file.content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
        continue;
      }
      names.push(trimmed.split("=")[0].trim());
    }
  }

  return unique(names);
}

function detectExternalServices(files: ProjectFile[], envNames: string[]) {
  const packageJson = parsePackageJson(files);
  const deps = {
    ...(packageJson?.dependencies ?? {}),
    ...(packageJson?.devDependencies ?? {}),
  };
  const dependencyNames = Object.keys(deps);
  const candidates = [
    { name: "Supabase", match: /(supabase|SUPABASE)/ },
    { name: "Stripe", match: /(stripe|STRIPE)/ },
    { name: "Firebase", match: /(firebase|FIREBASE)/ },
    { name: "Prisma", match: /(prisma|PRISMA|DATABASE_URL)/ },
    { name: "Postgres", match: /(^pg$|postgres|POSTGRES|DATABASE_URL)/ },
    { name: "MongoDB", match: /(mongoose|mongodb|MONGO)/ },
    { name: "Clerk", match: /(clerk|CLERK)/ },
    { name: "Auth0", match: /(auth0|AUTH0)/ },
    { name: "NextAuth", match: /(next-auth|NEXTAUTH|AUTH_SECRET)/ },
    { name: "OpenAI", match: /(openai|OPENAI)/ },
    { name: "Anthropic", match: /(anthropic|ANTHROPIC)/ },
    { name: "Resend", match: /(resend|RESEND)/ },
    { name: "SendGrid", match: /(sendgrid|SENDGRID)/ },
    { name: "Vercel", match: /(vercel|VERCEL)/ },
  ];
  const haystack = [...dependencyNames, ...envNames].join(" ");

  return candidates.filter((candidate) => candidate.match.test(haystack)).map((candidate) => candidate.name);
}

function importantConfigFiles(files: ProjectFile[]) {
  const patterns: Array<{ pattern: RegExp; reason: string }> = [
    { pattern: /(^|\/)package\.json$/i, reason: "Scripts and dependencies" },
    { pattern: /(^|\/)tsconfig\.json$/i, reason: "TypeScript compiler settings" },
    { pattern: /(^|\/)vite\.config\./i, reason: "Vite build configuration" },
    { pattern: /(^|\/)next\.config\./i, reason: "Next.js configuration" },
    { pattern: /(^|\/)vercel\.json$/i, reason: "Vercel deployment configuration" },
    { pattern: /(^|\/)netlify\.toml$/i, reason: "Netlify deployment configuration" },
    { pattern: /(^|\/)Dockerfile$/i, reason: "Container build instructions" },
    { pattern: /(^|\/)prisma\/schema\.prisma$/i, reason: "Database schema" },
    { pattern: /(^|\/)\.env\.example$/i, reason: "Documented environment variables" },
    { pattern: /(^|\/)README\.md$/i, reason: "Project documentation" },
    { pattern: /(^|\/)tailwind\.config\./i, reason: "Tailwind theme configuration" },
    { pattern: /(^|\/)eslint\.config\./i, reason: "Linting rules" },
  ];

  return files
    .flatMap((file) => patterns.filter((item) => item.pattern.test(file.path)).map((item) => ({ path: file.path, reason: item.reason })))
    .slice(0, 16);
}

function entryPoints(files: ProjectFile[]) {
  const patterns: Array<{ pattern: RegExp; reason: string }> = [
    { pattern: /(^|\/)src\/main\.(tsx|ts|jsx|js)$/i, reason: "Front-end boot file" },
    { pattern: /(^|\/)src\/App\.(tsx|ts|jsx|js)$/i, reason: "Main front-end component" },
    { pattern: /(^|\/)app\/layout\.(tsx|ts|jsx|js)$/i, reason: "Next.js app layout" },
    { pattern: /(^|\/)app\/page\.(tsx|ts|jsx|js)$/i, reason: "Next.js home page" },
    { pattern: /(^|\/)pages\/_app\.(tsx|ts|jsx|js)$/i, reason: "Next.js pages app wrapper" },
    { pattern: /(^|\/)(server|index|main)\.(js|ts|mjs|cjs)$/i, reason: "Server/runtime entry point" },
  ];

  return files
    .flatMap((file) => patterns.filter((item) => item.pattern.test(file.path)).map((item) => ({ path: file.path, reason: item.reason })))
    .slice(0, 12);
}

function apiRouteFiles(files: ProjectFile[]) {
  return unique(
    files
      .filter((file) => /app\/api\/.+\/route\.(ts|js)$/i.test(file.path) || /pages\/api\/.+\.(ts|js)$/i.test(file.path))
      .map((file) => file.path),
  );
}

function buildFolderTree(files: ProjectFile[]) {
  const tree: Record<string, unknown> = {};

  for (const file of files) {
    const parts = file.path.split("/").slice(0, 5);
    let node = tree;
    for (const part of parts) {
      node[part] = (node[part] as Record<string, unknown>) ?? {};
      node = node[part] as Record<string, unknown>;
    }
  }

  function render(node: Record<string, unknown>, depth = 0): string[] {
    return Object.keys(node)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, depth === 0 ? 18 : 28)
      .flatMap((key) => {
        const child = node[key] as Record<string, unknown>;
        const prefix = `${"  ".repeat(depth)}- ${key}`;
        const childLines = Object.keys(child).length && depth < 4 ? render(child, depth + 1) : [];
        return [prefix, ...childLines];
      });
  }

  return render(tree).join("\n") || "- No files detected";
}

function architectureSummary(map: Omit<ProjectMap, "architectureSummary">) {
  const pageCount = map.frontEndPages.length;
  const backendCount = map.backendRoutes.length;
  const serviceCopy = map.externalServices.length ? ` It appears to integrate with ${map.externalServices.join(", ")}.` : "";
  const envCopy = map.environmentVariables.length
    ? ` Barry found ${map.environmentVariables.length} environment variable name${map.environmentVariables.length === 1 ? "" : "s"} to document and review.`
    : " Barry did not detect environment variable names.";

  return `${map.projectName} looks like a ${map.detectedStack.framework} project using ${map.detectedStack.language} on ${map.detectedStack.runtime}. Barry mapped ${pageCount} front-end page${pageCount === 1 ? "" : "s"} and ${backendCount} back-end/API route${backendCount === 1 ? "" : "s"}.${serviceCopy}${envCopy} Start with the entry points and key configuration files before asking an AI coding tool to make larger changes.`;
}

export function buildProjectMap(project: ProjectInput): ProjectMap {
  const report = scanProject(project);
  const envNames = extractEnvironmentVariables(project.files);
  const baseMap = {
    projectName: project.name,
    fileCount: project.files.length,
    scanTime: new Date().toISOString(),
    detectedStack: {
      framework: report.detectedStack.framework,
      runtime: report.detectedStack.runtime,
      language: report.detectedStack.language,
      confidence: report.detectedStack.confidence,
    },
    frontEndPages: extractFrontEndPages(project.files),
    backendRoutes: extractBackendRoutes(project.files),
    apiRouteFiles: apiRouteFiles(project.files),
    externalServices: detectExternalServices(project.files, envNames),
    environmentVariables: envNames,
    importantConfigFiles: importantConfigFiles(project.files),
    entryPoints: entryPoints(project.files),
    folderTree: buildFolderTree(project.files),
  };

  return {
    ...baseMap,
    architectureSummary: architectureSummary(baseMap),
  };
}

function routeLines(routes: ProjectMapRoute[]) {
  return routes.length ? routes.map((route) => `- ${route.method} ${route.path} (${route.filePath})`).join("\n") : "- None detected";
}

function listLines(values: string[]) {
  return values.length ? values.map((value) => `- ${value}`).join("\n") : "- None detected";
}

function keyFileLines(files: ProjectMapKeyFile[]) {
  return files.length ? files.map((file) => `- ${file.path}: ${file.reason}`).join("\n") : "- None detected";
}

export function buildProjectMapMarkdown(map: ProjectMap) {
  return `# Barry Coder Project Map

## Summary

- Project: ${map.projectName}
- Framework: ${map.detectedStack.framework}
- Language: ${map.detectedStack.language}
- Runtime: ${map.detectedStack.runtime}
- Confidence: ${map.detectedStack.confidence}
- Files mapped after exclusions: ${map.fileCount}
- Generated: ${new Date(map.scanTime).toLocaleString()}

${map.architectureSummary}

## Front-end Pages

${routeLines(map.frontEndPages)}

## Back-end and API Routes

${routeLines(map.backendRoutes)}

## API Route Files

${listLines(map.apiRouteFiles)}

## External Services Detected

${listLines(map.externalServices)}

## Environment Variable Names

${listLines(map.environmentVariables)}

## Important Configuration Files

${keyFileLines(map.importantConfigFiles)}

## Likely Entry Points

${keyFileLines(map.entryPoints)}

## Folder Tree

\`\`\`text
${map.folderTree}
\`\`\`

## Coding Assistant Brief

Use this Project Map to understand the codebase before making changes. Start with the entry points, route files and configuration files listed above. Do not assume unlisted files are irrelevant; inspect them when the requested change touches their area.`;
}

export function downloadProjectMapMarkdown(map: ProjectMap) {
  const blob = new Blob([buildProjectMapMarkdown(map)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${map.projectName || "barry-coder"}-project-map.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
