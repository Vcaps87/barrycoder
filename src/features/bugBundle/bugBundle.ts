import { buildProjectMap } from "../projectMap/projectMap";
import type { ProjectFile, ProjectInput } from "../../scanner/types";

export type BugBundleFile = {
  path: string;
  reason: string;
  confidence: "High" | "Medium" | "Low";
  line?: number;
};

export type BugCause = {
  title: string;
  likelihood: "High" | "Medium" | "Low";
  why: string;
  firstCheck: string;
};

export type BugBundleInput = {
  errorMessage: string;
  reproductionSteps?: string;
  project?: ProjectInput | null;
};

export type BugBundleReport = {
  projectName: string;
  scanTime: string;
  errorSummary: string;
  detectedStack: string;
  relevantFiles: BugBundleFile[];
  relevantScripts: Array<{ name: string; command: string; reason: string }>;
  environmentVariables: string[];
  likelyCauses: BugCause[];
  debuggingOrder: string[];
  assistantInstruction: string;
  summary: string;
};

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".scss", ".md"];
const stopWords = new Set([
  "error",
  "failed",
  "cannot",
  "undefined",
  "null",
  "object",
  "function",
  "module",
  "line",
  "column",
  "with",
  "from",
  "this",
  "that",
  "when",
  "after",
  "before",
  "click",
  "user",
]);

function isUsefulFile(file: ProjectFile) {
  return file.path.toLowerCase().includes(".env") || sourceExtensions.some((extension) => file.path.toLowerCase().endsWith(extension));
}

function tokens(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_/.-]+/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 2 && !stopWords.has(token))
    .slice(0, 80);
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

function lineForIndex(content: string, index: number) {
  return content.slice(0, index).split(/\r?\n/).length;
}

function safeFirstLine(input: string) {
  return (
    input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !/^at\s/.test(line)) ?? "No error message provided."
  );
}

function parseStackFiles(errorMessage: string) {
  const references: Array<{ path: string; line?: number }> = [];
  const patterns = [
    /(?:at\s+.*?\()?([A-Za-z]:\\[^():]+|\.{0,2}\/[^():]+|[\w@./-]+\.(?:tsx?|jsx?|mjs|cjs|css|scss|json)):(\d+)(?::\d+)?/g,
    /(?:^|\s)([\w@./-]+\.(?:tsx?|jsx?|mjs|cjs|css|scss|json))\s+line\s+(\d+)/gim,
  ];

  for (const pattern of patterns) {
    for (const match of errorMessage.matchAll(pattern)) {
      references.push({
        path: match[1].replace(/\\/g, "/").replace(/^.*\/node_modules\//, "node_modules/"),
        line: Number(match[2]) || undefined,
      });
    }
  }

  return references;
}

function detectStackFromError(errorMessage: string, project?: ProjectInput | null) {
  const lower = errorMessage.toLowerCase();
  const hints = new Set<string>();

  if (project) {
    const map = buildProjectMap(project);
    hints.add(map.detectedStack.framework);
    if (map.detectedStack.runtime !== "Unknown") hints.add(map.detectedStack.runtime);
    if (map.detectedStack.language !== "Unknown") hints.add(map.detectedStack.language);
  }

  if (/next\.?js|next\/|app\/page|app\/api/.test(lower)) hints.add("Next.js");
  if (/vite|import\.meta\.env/.test(lower)) hints.add("Vite");
  if (/react|jsx|tsx|hydration|hook/.test(lower)) hints.add("React");
  if (/express|app\.(get|post|put|patch|delete)|listen eaddrinuse/.test(lower)) hints.add("Express");
  if (/typescript|tsc|type error|ts\d{4}/.test(lower)) hints.add("TypeScript");
  if (/prisma|supabase|postgres|sql/.test(lower)) hints.add("Database");
  if (/stripe|checkout|webhook/.test(lower)) hints.add("Stripe");

  return [...hints].filter(Boolean).join(", ") || "Unknown stack from pasted error";
}

function extractScripts(project?: ProjectInput | null, errorMessage = "") {
  if (!project) return [];
  const packageFile = project.files.find((file) => file.path.toLowerCase().endsWith("package.json"));
  if (!packageFile) return [];

  try {
    const parsed = JSON.parse(packageFile.content) as { scripts?: Record<string, string> };
    const scripts = parsed.scripts ?? {};
    const lower = errorMessage.toLowerCase();
    return Object.entries(scripts)
      .filter(([name, command]) => {
        const text = `${name} ${command}`.toLowerCase();
        return (
          /dev|start|build|test|lint|type|check|preview/.test(text) ||
          (lower.includes("build") && text.includes("build")) ||
          (lower.includes("test") && text.includes("test"))
        );
      })
      .slice(0, 8)
      .map(([name, command]) => ({
        name,
        command,
        reason: /build|type|lint|test/.test(`${name} ${command}`) ? "Useful for reproducing or verifying the fix." : "Useful for running the app locally.",
      }));
  } catch {
    return [];
  }
}

function extractEnvNames(project?: ProjectInput | null, errorMessage = "", relevantFiles: BugBundleFile[] = []) {
  const values = new Set<string>();
  const envPattern = /\b[A-Z][A-Z0-9_]{2,}\b/g;

  for (const match of errorMessage.matchAll(envPattern)) {
    values.add(match[0]);
  }

  if (project) {
    const relevantPaths = new Set(relevantFiles.map((file) => file.path));
    const files = project.files.filter((file) => file.path.toLowerCase().includes(".env") || relevantPaths.has(file.path));
    for (const file of files) {
      const patterns = [
        /(?:process\.env|import\.meta\.env)\.([A-Z0-9_]+)/g,
        /^([A-Z0-9_]+)\s*=/gm,
      ];
      for (const pattern of patterns) {
        for (const match of file.content.matchAll(pattern)) {
          values.add(match[1]);
        }
      }
    }
  }

  return [...values].filter((name) => !["GET", "POST", "PUT", "PATCH", "DELETE", "JSON", "HTML"].includes(name)).sort();
}

function scoreFiles(project: ProjectInput, errorMessage: string, reproductionSteps = "") {
  const errorTokens = tokens(`${errorMessage}\n${reproductionSteps}`);
  const stackRefs = parseStackFiles(errorMessage);
  const stackPaths = stackRefs.map((ref) => ref.path.toLowerCase());
  const lowerError = errorMessage.toLowerCase();

  return project.files
    .filter(isUsefulFile)
    .map((file) => {
      const path = file.path.toLowerCase();
      const content = file.content.toLowerCase();
      const reasons: string[] = [];
      let score = 0;
      let line: number | undefined;

      for (const ref of stackRefs) {
        const normalized = ref.path.toLowerCase();
        if (path.endsWith(normalized) || normalized.endsWith(path) || path.includes(normalized.split("/").pop() ?? "")) {
          score += 18;
          line = ref.line;
          reasons.push(ref.line ? `Named in stack trace near line ${ref.line}` : "Named in stack trace");
        }
      }

      for (const token of errorTokens) {
        if (path.includes(token)) {
          score += 5;
          reasons.push(`Path matches "${token}"`);
        }
        if (content.includes(token)) {
          score += 1.5;
          reasons.push(`Content references "${token}"`);
        }
      }

      if (/module not found|can't resolve|cannot find module/.test(lowerError) && file.path.toLowerCase().endsWith("package.json")) {
        score += 9;
        reasons.push("Dependency or import error often starts with package.json");
      }
      if (/env|environment|secret|api key|missing variable/.test(lowerError) && /(\.env|process\.env|import\.meta\.env|config)/i.test(file.path + file.content)) {
        score += 8;
        reasons.push("Environment/configuration is mentioned by the error");
      }
      if (/404|405|route|fetch|axios|api/.test(lowerError) && /(api|route|server|fetch|axios|express)/i.test(file.path + file.content)) {
        score += 7;
        reasons.push("API or route wiring is mentioned by the error");
      }
      if (/hydration|render|component|hook|react|jsx/.test(lowerError) && /\.(tsx|jsx|css|scss)$/i.test(file.path)) {
        score += 5;
        reasons.push("React/UI error surface");
      }
      if (/prisma|database|sql|supabase|postgres/.test(lowerError) && /(prisma|database|sql|supabase|schema|migration)/i.test(file.path + file.content)) {
        score += 8;
        reasons.push("Database-related error surface");
      }

      return {
        file,
        score,
        line,
        reasons: unique(reasons).slice(0, 3),
        stackMentioned: stackPaths.some((ref) => path.endsWith(ref) || ref.endsWith(path)),
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((item): BugBundleFile => ({
      path: item.file.path,
      line: item.line,
      confidence: item.score >= 15 ? "High" : item.score >= 7 ? "Medium" : "Low",
      reason: item.reasons.join("; ") || "Potentially related to the pasted error",
    }));
}

function fallbackFiles(project?: ProjectInput | null) {
  if (!project) return [];
  const map = buildProjectMap(project);
  return [
    ...map.entryPoints.slice(0, 4).map((file): BugBundleFile => ({ path: file.path, reason: `Fallback entry point: ${file.reason}`, confidence: "Low" })),
    ...map.importantConfigFiles.slice(0, 3).map((file): BugBundleFile => ({ path: file.path, reason: `Fallback config file: ${file.reason}`, confidence: "Low" })),
  ];
}

function likelyCauses(errorMessage: string, reproductionSteps = "") {
  const text = `${errorMessage}\n${reproductionSteps}`.toLowerCase();
  const causes: BugCause[] = [];

  function add(pattern: RegExp, cause: BugCause) {
    if (pattern.test(text)) causes.push(cause);
  }

  add(/module not found|can't resolve|cannot find module|err_module_not_found/, {
    title: "Missing dependency or broken import path",
    likelihood: "High",
    why: "The error says a module cannot be resolved.",
    firstCheck: "Check the import path, file name casing, and package.json dependencies.",
  });
  add(/undefined|null|cannot read propert|reading ['"`][^'"`]+['"`]|is not a function/, {
    title: "A value is missing before it is used",
    likelihood: "High",
    why: "The error suggests code is reading a property or function from a missing value.",
    firstCheck: "Find the named variable/property and confirm loading, empty and error states are handled.",
  });
  add(/404|not found|405|method not allowed|failed to fetch|networkerror|axioserror/, {
    title: "Frontend request and backend route may not line up",
    likelihood: "High",
    why: "The error points at a network request, missing endpoint or wrong HTTP method.",
    firstCheck: "Compare the frontend call path/method with the backend route path/method.",
  });
  add(/env|environment|api key|secret|missing.*variable|process\.env|import\.meta\.env/, {
    title: "Environment variable is missing or misnamed",
    likelihood: "High",
    why: "The error references configuration, API keys or environment access.",
    firstCheck: "Check variable names only. Do not paste or expose secret values.",
  });
  add(/hydration|server rendered|client component|use client/, {
    title: "Server/client rendering mismatch",
    likelihood: "Medium",
    why: "The error uses React or Next.js hydration language.",
    firstCheck: "Look for browser-only code running during server render or missing use client boundaries.",
  });
  add(/eaddrinuse|address already in use|port \d+ is already in use/, {
    title: "Local port is already in use",
    likelihood: "High",
    why: "The runtime cannot bind to the requested development port.",
    firstCheck: "Stop the existing process or start the app on a different port.",
  });
  add(/prisma|database|relation|sql|postgres|supabase|migration/, {
    title: "Database schema, query or connection issue",
    likelihood: "Medium",
    why: "The error mentions database tooling, SQL, migrations or relations.",
    firstCheck: "Check connection env names, generated client state, and whether migrations were applied.",
  });
  add(/stripe|checkout|webhook|payment_intent|price_/, {
    title: "Payment provider configuration issue",
    likelihood: "Medium",
    why: "The error mentions Stripe/payment concepts.",
    firstCheck: "Confirm test/live mode is not mixed and required Stripe env names are present.",
  });
  add(/ts\d{4}|type error|typescript|not assignable|property .* does not exist/, {
    title: "TypeScript contract mismatch",
    likelihood: "Medium",
    why: "The error is a compile-time type failure.",
    firstCheck: "Inspect the named type, prop, API response or function signature first.",
  });

  if (!causes.length) {
    causes.push({
      title: "Needs targeted reproduction",
      likelihood: "Medium",
      why: "Barry could not match the error to a common pattern.",
      firstCheck: "Reproduce the issue once, then inspect the first file named in the stack trace or the affected user flow.",
    });
  }

  return causes.slice(0, 6);
}

function debuggingOrder(report: Omit<BugBundleReport, "debuggingOrder" | "assistantInstruction">, reproductionSteps = "") {
  const steps = [
    "Reproduce the bug once and capture the exact error text.",
    "Inspect the high-confidence relevant files first.",
  ];

  if (report.environmentVariables.length) steps.push("Check the listed environment variable names exist, using placeholders only.");
  if (report.relevantScripts.some((script) => /type|lint|build/i.test(`${script.name} ${script.command}`))) {
    steps.push("Run the relevant typecheck, lint or build script to confirm whether the bug is compile-time or runtime.");
  }
  if (/fetch|route|api|404|405|axios/i.test(report.errorSummary)) steps.push("Compare frontend request paths and methods with backend routes.");
  if (reproductionSteps.trim()) steps.push("Follow the reproduction steps after the fix to confirm the exact user flow works.");

  steps.push("Make the smallest fix, then run the safest available verification script.");
  steps.push("Confirm no secret values were logged, pasted or added to exports.");

  return unique(steps);
}

function assistantInstruction(report: Omit<BugBundleReport, "assistantInstruction">, reproductionSteps = "") {
  return `# Barry Coder Bug Bundle

Error summary:
${report.errorSummary}

Detected stack:
${report.detectedStack}

Reproduction steps:
${reproductionSteps.trim() || "Not provided"}

Likely relevant files:
${report.relevantFiles.map((file) => `- ${file.path}${file.line ? `:${file.line}` : ""}: ${file.reason}`).join("\n") || "- No project files were uploaded or matched."}

Environment variable names mentioned:
${report.environmentVariables.map((name) => `- ${name}`).join("\n") || "- None detected"}

Likely causes:
${report.likelyCauses.map((cause) => `- ${cause.title}: ${cause.firstCheck}`).join("\n")}

Debugging order:
${report.debuggingOrder.map((step) => `- ${step}`).join("\n")}

Instructions:
- Start with the files and causes above.
- Do not make broad refactors while debugging.
- Do not expose or print secret values.
- Explain any extra files you need to inspect before changing them.
- After fixing, run the most relevant verification command from the scripts list.`;
}

export function buildBugBundleReport(input: BugBundleInput): BugBundleReport {
  const errorMessage = input.errorMessage.trim();
  const reproductionSteps = input.reproductionSteps?.trim() ?? "";
  const project = input.project ?? null;
  const relevantFiles = project ? scoreFiles(project, errorMessage, reproductionSteps) : [];
  const files = relevantFiles.length ? relevantFiles : fallbackFiles(project);
  const scripts = extractScripts(project, errorMessage);
  const envNames = extractEnvNames(project, errorMessage, files);
  const causes = likelyCauses(errorMessage, reproductionSteps);
  const baseReport = {
    projectName: project?.name ?? "Pasted error",
    scanTime: new Date().toISOString(),
    errorSummary: safeFirstLine(errorMessage),
    detectedStack: detectStackFromError(errorMessage, project),
    relevantFiles: files,
    relevantScripts: scripts,
    environmentVariables: envNames,
    likelyCauses: causes,
    summary: `Barry found ${files.length} likely file${files.length === 1 ? "" : "s"}, ${causes.length} likely cause${causes.length === 1 ? "" : "s"} and ${scripts.length} useful script${scripts.length === 1 ? "" : "s"} for this debugging brief.`,
  };
  const report = {
    ...baseReport,
    debuggingOrder: debuggingOrder(baseReport, reproductionSteps),
  };

  return {
    ...report,
    assistantInstruction: assistantInstruction(report, reproductionSteps),
  };
}

export function buildBugBundleMarkdown(report: BugBundleReport) {
  return `# Barry Coder Bug Bundle

## Summary

- Project: ${report.projectName}
- Generated: ${new Date(report.scanTime).toLocaleString()}
- Detected stack: ${report.detectedStack}

${report.summary}

## Error Summary

${report.errorSummary}

## Likely Relevant Files

${report.relevantFiles.map((file) => `- ${file.path}${file.line ? `:${file.line}` : ""} (${file.confidence}): ${file.reason}`).join("\n") || "- No files matched."}

## Relevant Scripts

${report.relevantScripts.map((script) => `- npm run ${script.name}: ${script.command} (${script.reason})`).join("\n") || "- None detected."}

## Environment Variable Names

${report.environmentVariables.map((name) => `- ${name}`).join("\n") || "- None detected."}

## Likely Causes

${report.likelyCauses.map((cause) => `- ${cause.likelihood}: ${cause.title}. ${cause.firstCheck}`).join("\n")}

## Suggested Debugging Order

${report.debuggingOrder.map((step) => `- ${step}`).join("\n")}

## Copy Into Coding Assistant

${report.assistantInstruction}`;
}

export function downloadBugBundleMarkdown(report: BugBundleReport) {
  const blob = new Blob([buildBugBundleMarkdown(report)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.projectName || "barry-coder"}-bug-bundle.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
