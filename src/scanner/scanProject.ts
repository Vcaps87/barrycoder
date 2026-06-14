import type {
  DetectedStack,
  Finding,
  FindingCategory,
  FindingSeverity,
  ProjectFile,
  ProjectInput,
  ScanReport,
} from "./types";

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const severityRank: Record<FindingSeverity, number> = {
  pass: 0,
  review: 1,
  warning: 2,
  critical: 3,
};

function findFile(files: ProjectFile[], name: string) {
  return files.find((file) => file.path.split("/").pop()?.toLowerCase() === name.toLowerCase());
}

function filesMatching(files: ProjectFile[], predicate: (file: ProjectFile) => boolean) {
  return files.filter(predicate);
}

function sourceFiles(files: ProjectFile[]) {
  return files.filter((file) => sourceExtensions.some((extension) => file.path.toLowerCase().endsWith(extension)));
}

function addFinding(
  findings: Finding[],
  input: Omit<Finding, "id" | "safeToIncludeInExport"> & { safeToIncludeInExport?: boolean },
) {
  findings.push({
    ...input,
    id: `${input.ruleId}-${findings.length + 1}`,
    safeToIncludeInExport: input.safeToIncludeInExport ?? true,
  });
}

function parsePackageJson(packageFile?: ProjectFile) {
  if (!packageFile) {
    return null;
  }

  try {
    return JSON.parse(packageFile.content) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      engines?: Record<string, string>;
      name?: string;
    };
  } catch {
    return null;
  }
}

function detectStack(files: ProjectFile[]): DetectedStack {
  const packageJson = parsePackageJson(findFile(files, "package.json"));
  const deps = {
    ...(packageJson?.dependencies ?? {}),
    ...(packageJson?.devDependencies ?? {}),
  };
  const filePaths = files.map((file) => file.path.toLowerCase());
  const hasNext = Boolean(deps.next) || filePaths.some((path) => path.endsWith("next.config.js") || path.endsWith("next.config.mjs"));
  const hasVite = Boolean(deps.vite) || filePaths.some((path) => path.includes("vite.config."));
  const hasExpress =
    Boolean(deps.express) ||
    sourceFiles(files).some((file) => /from\s+["']express["']|require\(["']express["']\)/.test(file.content));

  const language = files.some((file) => file.path.endsWith(".ts") || file.path.endsWith(".tsx")) ? "TypeScript" : "JavaScript";

  if (hasNext) {
    return {
      framework: "Next.js",
      runtime: "Node.js",
      language,
      confidence: "High",
      scripts: packageJson?.scripts ?? {},
    };
  }

  if (hasVite) {
    return {
      framework: "React with Vite",
      runtime: "Browser / Node.js tooling",
      language,
      confidence: "High",
      scripts: packageJson?.scripts ?? {},
    };
  }

  if (hasExpress) {
    return {
      framework: "Node with Express",
      runtime: "Node.js",
      language,
      confidence: "High",
      scripts: packageJson?.scripts ?? {},
    };
  }

  return {
    framework: "Generic JavaScript project",
    runtime: packageJson ? "Node.js" : "Unknown",
    language,
    confidence: packageJson ? "Medium" : "Low",
    scripts: packageJson?.scripts ?? {},
  };
}

function lineForIndex(content: string, index: number) {
  return content.slice(0, index).split(/\r?\n/).length;
}

function lineReferencesForEnv(
  refs: Map<string, Map<string, Set<number>>>,
  names: string[],
  envVariables?: Map<string, { value: string; line: number }>,
  envFile?: ProjectFile,
) {
  const lineReferences: Array<{ filePath: string; line: number }> = [];

  for (const name of names) {
    for (const [filePath, lines] of refs.get(name) ?? []) {
      for (const line of lines) {
        lineReferences.push({ filePath, line });
      }
    }

    const envLine = envVariables?.get(name)?.line;
    if (envFile && envLine) {
      lineReferences.push({ filePath: envFile.path, line: envLine });
    }
  }

  return lineReferences;
}

function pathsForEnv(refs: Map<string, Map<string, Set<number>>>, names: string[]) {
  return [...new Set(names.flatMap((name) => [...(refs.get(name)?.keys() ?? [])]))];
}

function referencedEnv(files: ProjectFile[]) {
  const matches = new Map<string, Map<string, Set<number>>>();
  const envPattern = /(?:process\.env\.|import\.meta\.env\.)([A-Z0-9_]+)/g;

  for (const file of sourceFiles(files)) {
    for (const match of file.content.matchAll(envPattern)) {
      const variable = match[1];
      if (!matches.has(variable)) {
        matches.set(variable, new Map());
      }
      const variableFiles = matches.get(variable);
      if (!variableFiles?.has(file.path)) {
        variableFiles?.set(file.path, new Set());
      }
      variableFiles?.get(file.path)?.add(lineForIndex(file.content, match.index ?? 0));
    }
  }

  return matches;
}

function exampleEnv(files: ProjectFile[]) {
  const envFile = files.find((file) => file.path.toLowerCase().endsWith(".env.example"));
  const variables = new Map<string, { value: string; line: number }>();

  if (!envFile) {
    return { envFile, variables };
  }

  for (const [index, line] of envFile.content.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }

    const [name, ...rest] = trimmed.split("=");
    variables.set(name.trim(), { value: rest.join("=").trim(), line: index + 1 });
  }

  return { envFile, variables };
}

function isSecretLike(name: string) {
  return /(SECRET|TOKEN|KEY|PASSWORD|PRIVATE|JWT|DSN)/i.test(name);
}

function hardCodedUrls(files: ProjectFile[]) {
  const matches: Array<{ filePath: string; value: string; line: number }> = [];
  const urlPattern = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|[^\s"'`)>]+)/g;

  for (const file of sourceFiles(files)) {
    for (const match of file.content.matchAll(urlPattern)) {
      matches.push({ filePath: file.path, value: match[0], line: lineForIndex(file.content, match.index ?? 0) });
    }
  }

  return matches;
}

function extractFrontendCalls(files: ProjectFile[]) {
  const calls: Array<{ filePath: string; method: string; path: string }> = [];
  const fetchPattern = /fetch\(\s*["'`](\/api\/[^"'`]+)["'`](?:\s*,\s*\{[^}]*method:\s*["'`](\w+)["'`])?/gms;
  const axiosPattern = /axios\.(get|post|put|patch|delete)\(\s*["'`](\/api\/[^"'`]+)["'`]/gms;

  for (const file of sourceFiles(files)) {
    for (const match of file.content.matchAll(fetchPattern)) {
      calls.push({ filePath: file.path, path: match[1], method: (match[2] ?? "GET").toUpperCase() });
    }
    for (const match of file.content.matchAll(axiosPattern)) {
      calls.push({ filePath: file.path, path: match[2], method: match[1].toUpperCase() });
    }
  }

  return calls;
}

function extractBackendRoutes(files: ProjectFile[]) {
  const routes: Array<{ filePath: string; method: string; path: string }> = [];
  const expressPattern = /\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]+)["'`]/gms;

  for (const file of sourceFiles(files)) {
    for (const match of file.content.matchAll(expressPattern)) {
      routes.push({ filePath: file.path, method: match[1].toUpperCase(), path: match[2] });
    }

    const nextRoute = file.path.match(/app\/api\/(.+)\/route\.(ts|js)$/i);
    if (nextRoute) {
      const routePath = `/api/${nextRoute[1].replace(/\[(.+?)\]/g, ":$1")}`;
      const methods = [...file.content.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)/g)].map((match) => match[1]);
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

function addProjectSetupFindings(files: ProjectFile[], findings: Finding[]) {
  const packageFile = findFile(files, "package.json");
  const packageJson = parsePackageJson(packageFile);
  const scripts = packageJson?.scripts ?? {};

  if (!packageFile) {
    addFinding(findings, {
      ruleId: "setup-package-json",
      category: "Project setup",
      severity: "warning",
      title: "No package.json found",
      plainEnglishSummary: "Barry could not find a package.json file after exclusions.",
      whyItMatters: "Without package metadata it is harder to identify scripts, dependencies and runtime requirements.",
      suggestedAction: "Confirm the uploaded folder is the project root, or add package metadata if this is a Node project.",
      filePaths: [],
    });
    return;
  }

  addFinding(findings, {
    ruleId: "setup-package-json",
    category: "Project setup",
    severity: "pass",
    title: "package.json found",
    plainEnglishSummary: "Barry found the main package metadata for this project.",
    whyItMatters: "This helps identify stack, scripts and runtime dependencies.",
    suggestedAction: "No action needed.",
    filePaths: [packageFile.path],
  });

  for (const scriptName of ["dev", "build", "start"]) {
    addFinding(findings, {
      ruleId: `setup-script-${scriptName}`,
      category: "Project setup",
      severity: scripts[scriptName] ? "pass" : scriptName === "start" ? "review" : "warning",
      title: scripts[scriptName] ? `${scriptName} script found` : `${scriptName} script missing`,
      plainEnglishSummary: scripts[scriptName]
        ? `The project defines a ${scriptName} script.`
        : `Barry could not find a ${scriptName} script in package.json.`,
      whyItMatters: "Hosting providers and coding assistants often rely on clear scripts to run, build and start the app.",
      suggestedAction: scripts[scriptName] ? "No action needed." : `Add a clear ${scriptName} script if this project needs one.`,
      filePaths: [packageFile.path],
    });
  }

  const readme = findFile(files, "README.md");
  const gitignore = findFile(files, ".gitignore");
  const nodeVersion = findFile(files, ".nvmrc") || Boolean(packageJson?.engines?.node);

  addFinding(findings, {
    ruleId: "setup-readme",
    category: "Project setup",
    severity: readme ? "pass" : "review",
    title: readme ? "README found" : "README missing",
    plainEnglishSummary: readme ? "The project includes a README." : "Barry could not find a README.md file.",
    whyItMatters: "A README gives future you and coding assistants useful project context.",
    suggestedAction: readme ? "No action needed." : "Add a short README describing how to run and deploy the app.",
    filePaths: readme ? [readme.path] : [],
  });

  addFinding(findings, {
    ruleId: "setup-gitignore",
    category: "Project setup",
    severity: gitignore ? "pass" : "review",
    title: gitignore ? ".gitignore found" : ".gitignore missing",
    plainEnglishSummary: gitignore ? "The project includes a .gitignore file." : "Barry could not find a .gitignore file.",
    whyItMatters: "A missing .gitignore can lead to generated files or local secrets being committed accidentally.",
    suggestedAction: gitignore ? "No action needed." : "Add a .gitignore that excludes node_modules, builds and local env files.",
    filePaths: gitignore ? [gitignore.path] : [],
  });

  addFinding(findings, {
    ruleId: "setup-node-version",
    category: "Project setup",
    severity: nodeVersion ? "pass" : "review",
    title: nodeVersion ? "Node version declared" : "Node version not declared",
    plainEnglishSummary: nodeVersion
      ? "The project declares a Node.js version."
      : "Barry could not find a clear Node.js version declaration.",
    whyItMatters: "Different Node versions can behave differently between local development and deployment.",
    suggestedAction: nodeVersion ? "No action needed." : "Add an engines.node field or .nvmrc file.",
    filePaths: findFile(files, ".nvmrc") ? [findFile(files, ".nvmrc")!.path] : [packageFile.path],
  });
}

function addEnvironmentFindings(files: ProjectFile[], findings: Finding[]) {
  const refs = referencedEnv(files);
  const { envFile, variables } = exampleEnv(files);

  if (!envFile && refs.size > 0) {
    const referencedFiles = [...new Set([...refs.values()].flatMap((fileMap) => [...fileMap.keys()]))];
    addFinding(findings, {
      ruleId: "env-example-missing",
      category: "Environment variables",
      severity: "warning",
      title: ".env.example missing",
      plainEnglishSummary: `${refs.size} environment variable names are referenced, but no .env.example file was found.`,
      whyItMatters: "Deployments often fail when required environment variables are not documented.",
      suggestedAction: "Create a .env.example file with variable names only and placeholder values.",
      filePaths: referencedFiles.slice(0, 8),
      safeDetails: [`Referenced names: ${[...refs.keys()].join(", ")}`],
      lineReferences: lineReferencesForEnv(refs, [...refs.keys()]),
    });
  }

  const referencedNames = new Set(refs.keys());
  const documentedNames = new Set(variables.keys());
  const missing = [...referencedNames].filter((name) => !documentedNames.has(name));
  const unused = [...documentedNames].filter((name) => !referencedNames.has(name));

  if (missing.length > 0) {
    addFinding(findings, {
      ruleId: "env-missing-docs",
      category: "Environment variables",
      severity: "warning",
      title: "Referenced variables missing from .env.example",
      plainEnglishSummary: `${missing.length} variable name${missing.length === 1 ? " is" : "s are"} used in code but not documented.`,
      whyItMatters: "A missing variable can make a deployed app fail even when it works locally.",
      suggestedAction: `Add these names to .env.example: ${missing.join(", ")}.`,
      filePaths: pathsForEnv(refs, missing),
      safeDetails: [`Missing from .env.example: ${missing.join(", ")}`],
      lineReferences: lineReferencesForEnv(refs, missing),
    });
  }

  if (unused.length > 0 && envFile) {
    addFinding(findings, {
      ruleId: "env-unused-example",
      category: "Environment variables",
      severity: "review",
      title: "Documented variables may be unused",
      plainEnglishSummary: `${unused.length} variable name${unused.length === 1 ? " appears" : "s appear"} in .env.example but not in source code.`,
      whyItMatters: "Unused configuration can confuse future changes and deployments.",
      suggestedAction: `Review whether these names are still needed: ${unused.join(", ")}.`,
      filePaths: [envFile.path],
      safeDetails: [`Documented but not detected in source: ${unused.join(", ")}`],
      lineReferences: lineReferencesForEnv(refs, unused, variables, envFile),
    });
  }

  const publicSecrets = [...referencedNames, ...documentedNames].filter(
    (name) => /^(NEXT_PUBLIC_|VITE_)/.test(name) && isSecretLike(name),
  );
  if (publicSecrets.length > 0) {
    addFinding(findings, {
      ruleId: "env-public-secret-name",
      category: "Environment variables",
      severity: "warning",
      title: "Likely secret exposed to browser",
      plainEnglishSummary: "One or more public environment variable names look like secrets.",
      whyItMatters: "NEXT_PUBLIC_ and VITE_ variables are intended for browser-exposed values.",
      suggestedAction: `Review these names and move secrets server-side: ${publicSecrets.join(", ")}.`,
      filePaths: [...new Set([...(envFile ? [envFile.path] : []), ...pathsForEnv(refs, publicSecrets)])],
      safeDetails: [`Public names that look secret-like: ${publicSecrets.join(", ")}`],
      lineReferences: lineReferencesForEnv(refs, publicSecrets, variables, envFile),
    });
  }

  const realLookingValues = [...variables.entries()].filter(
    ([name, entry]) =>
      entry.value &&
      !/^(changeme|example|your-|placeholder|xxx|todo)$/i.test(entry.value) &&
      (isSecretLike(name) || entry.value.length > 18),
  );
  if (realLookingValues.length > 0 && envFile) {
    const names = realLookingValues.map(([name]) => name);
    addFinding(findings, {
      ruleId: "env-example-secret-values",
      category: "Environment variables",
      severity: "warning",
      title:
        names.length === 1
          ? `${names[0]} may contain a real value in .env.example`
          : `${names.length} .env.example variables may contain real values`,
      plainEnglishSummary: `Barry found example environment entries with real-looking values. Variable name${names.length === 1 ? "" : "s"}: ${names.join(", ")}.`,
      whyItMatters: "Example env files are often committed and shared. Secret values should not be included.",
      suggestedAction: `Replace values with safe placeholders such as ${names.map((name) => `${name}=your-value-here`).join(", ")}. Barry only reports variable names, not secret values.`,
      filePaths: [envFile.path],
      safeDetails: [`Real-looking value names: ${names.join(", ")}`],
      lineReferences: lineReferencesForEnv(refs, names, variables, envFile),
      safeToIncludeInExport: true,
    });
  }

  if (refs.size === 0 && variables.size === 0) {
    addFinding(findings, {
      ruleId: "env-none-detected",
      category: "Environment variables",
      severity: "pass",
      title: "No environment variable issues detected",
      plainEnglishSummary: "Barry did not find environment variables to review in this scan.",
      whyItMatters: "Small static projects may not need environment configuration.",
      suggestedAction: "No action needed.",
      filePaths: [],
    });
  }
}

function addDeploymentFindings(files: ProjectFile[], findings: Finding[], stack: DetectedStack) {
  const urls = hardCodedUrls(files);
  const localhost = urls.filter((match) => /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(match.value));

  if (localhost.length > 0) {
    addFinding(findings, {
      ruleId: "deploy-localhost",
      category: "Deployment risks",
      severity: "warning",
      title: "Localhost references found",
      plainEnglishSummary: `${localhost.length} localhost-style URL reference${localhost.length === 1 ? " was" : "s were"} found in source code.`,
      whyItMatters: "Localhost URLs usually work only on your machine and can fail after deployment.",
      suggestedAction: "Move environment-specific URLs into environment variables.",
      filePaths: [...new Set(localhost.map((match) => match.filePath))],
      safeDetails: ["Detected localhost-style URL references. Values are not included in the report."],
      lineReferences: localhost.map((match) => ({ filePath: match.filePath, line: match.line })),
    });
  } else {
    addFinding(findings, {
      ruleId: "deploy-localhost",
      category: "Deployment risks",
      severity: "pass",
      title: "No localhost references found",
      plainEnglishSummary: "Barry did not find obvious localhost URLs in source files.",
      whyItMatters: "This reduces a common deployment failure risk.",
      suggestedAction: "No action needed.",
      filePaths: [],
    });
  }

  if (stack.framework === "Node with Express" && !Object.keys(stack.scripts).includes("start")) {
    addFinding(findings, {
      ruleId: "deploy-express-start",
      category: "Deployment risks",
      severity: "warning",
      title: "Express app may be missing a production start script",
      plainEnglishSummary: "This looks like an Express project, but Barry did not find a start script.",
      whyItMatters: "Render, Railway and other hosts usually need a reliable start command.",
      suggestedAction: "Add a production start script such as node server.js or node dist/server.js.",
      filePaths: findFile(files, "package.json") ? [findFile(files, "package.json")!.path] : [],
    });
  }

  const debugFiles = sourceFiles(files).filter((file) => /debug:\s*true|NODE_ENV\s*===?\s*["']development["']/.test(file.content));
  if (debugFiles.length > 0) {
    addFinding(findings, {
      ruleId: "deploy-debug-settings",
      category: "Deployment risks",
      severity: "review",
      title: "Development-only settings found",
      plainEnglishSummary: "Barry found code that appears to branch on development or enable debugging.",
      whyItMatters: "Debug settings can be harmless, but they are worth checking before deployment.",
      suggestedAction: "Review these files and confirm production behaviour is intentional.",
      filePaths: debugFiles.map((file) => file.path),
    });
  }
}

function addRouteFindings(files: ProjectFile[], findings: Finding[]) {
  const calls = extractFrontendCalls(files);
  const routes = extractBackendRoutes(files);

  if (calls.length === 0 || routes.length === 0) {
    addFinding(findings, {
      ruleId: "routes-not-enough-data",
      category: "Route mismatches",
      severity: "review",
      title: "Route comparison has limited evidence",
      plainEnglishSummary: "Barry did not find enough front-end calls and back-end routes to compare confidently.",
      whyItMatters: "Some frameworks hide route wiring or use generated clients, so this check can be incomplete.",
      suggestedAction: "Review API calls manually if routing has recently changed.",
      filePaths: [...new Set([...calls, ...routes].map((item) => item.filePath))].slice(0, 8),
    });
    return;
  }

  const routeKeys = new Set(routes.map((route) => `${route.method}:${route.path}`));
  const routePaths = new Set(routes.map((route) => route.path));
  const mismatches = calls.filter((call) => !routeKeys.has(`${call.method}:${call.path}`) && !routeKeys.has(`ANY:${call.path}`));
  const pathOnlyMatches = mismatches.filter((call) => routePaths.has(call.path));

  if (mismatches.length > 0) {
    addFinding(findings, {
      ruleId: "routes-mismatch",
      category: "Route mismatches",
      severity: "warning",
      title: "Possible API route mismatch",
      plainEnglishSummary: `${mismatches.length} front-end request${mismatches.length === 1 ? " does" : "s do"} not clearly match detected back-end routes.`,
      whyItMatters: "A route mismatch can create 404 or method errors after deployment.",
      suggestedAction: pathOnlyMatches.length
        ? "Review HTTP methods as well as route paths for these calls."
        : "Compare the listed front-end calls with your API route files.",
      filePaths: [...new Set([...mismatches.map((call) => call.filePath), ...routes.map((route) => route.filePath)])].slice(0, 10),
    });
  } else {
    addFinding(findings, {
      ruleId: "routes-match",
      category: "Route mismatches",
      severity: "pass",
      title: "Detected API calls match available routes",
      plainEnglishSummary: "Barry matched detected front-end API requests to route definitions.",
      whyItMatters: "This lowers the risk of simple route wiring mistakes.",
      suggestedAction: "No action needed.",
      filePaths: [...new Set([...calls, ...routes].map((item) => item.filePath))].slice(0, 8),
    });
  }
}

function addHygieneFindings(files: ProjectFile[], findings: Finding[]) {
  const emptyFiles = files.filter((file) => file.content.trim().length === 0);
  const largeSourceFiles = sourceFiles(files).filter((file) => file.content.length > 50_000);
  const todoFiles = sourceFiles(files).filter((file) => /TODO|FIXME/i.test(file.content));
  const consoleFiles = sourceFiles(files).filter((file) => /console\.(log|debug|warn|error)\(/.test(file.content));
  const placeholderFiles = files.filter((file) => /lorem ipsum|coming soon|todo:|placeholder/i.test(file.content));

  const checks: Array<{
    ruleId: string;
    title: string;
    severity: FindingSeverity;
    files: ProjectFile[];
    summary: string;
    why: string;
    action: string;
  }> = [
    {
      ruleId: "hygiene-empty-files",
      title: "Empty files found",
      severity: "review",
      files: emptyFiles,
      summary: "Barry found files with no content.",
      why: "Empty files can be harmless, but they sometimes indicate unfinished work or mistaken imports.",
      action: "Remove empty files or add content if they are intentionally referenced.",
    },
    {
      ruleId: "hygiene-large-files",
      title: "Large source files found",
      severity: "review",
      files: largeSourceFiles,
      summary: "Barry found unusually large source files.",
      why: "Very large files are harder for humans and coding assistants to change safely.",
      action: "Review whether these files should be split before major changes.",
    },
    {
      ruleId: "hygiene-todos",
      title: "TODO or FIXME markers found",
      severity: "review",
      files: todoFiles,
      summary: "Barry found comments that mark unfinished work.",
      why: "Unfinished notes are often useful, but should be reviewed before deployment.",
      action: "Check whether these comments indicate real release blockers.",
    },
    {
      ruleId: "hygiene-console",
      title: "Console logging found",
      severity: "review",
      files: consoleFiles,
      summary: "Barry found console logging in source files.",
      why: "Logs can leak implementation detail or make production debugging noisy.",
      action: "Remove debug logs or replace them with intentional logging.",
    },
    {
      ruleId: "hygiene-placeholders",
      title: "Placeholder content found",
      severity: "review",
      files: placeholderFiles,
      summary: "Barry found content that looks like placeholder or unfinished text.",
      why: "Placeholder text can accidentally ship to users.",
      action: "Review and replace placeholder content before deployment.",
    },
  ];

  for (const check of checks) {
    if (check.files.length === 0) {
      continue;
    }

    addFinding(findings, {
      ruleId: check.ruleId,
      category: "Code hygiene",
      severity: check.severity,
      title: check.title,
      plainEnglishSummary: check.summary,
      whyItMatters: check.why,
      suggestedAction: check.action,
      filePaths: check.files.map((file) => file.path).slice(0, 10),
    });
  }

  if (!checks.some((check) => check.files.length > 0)) {
    addFinding(findings, {
      ruleId: "hygiene-no-obvious-issues",
      category: "Code hygiene",
      severity: "pass",
      title: "No obvious hygiene issues detected",
      plainEnglishSummary: "Barry did not find TODO markers, debug logs, empty source files or obvious placeholders.",
      whyItMatters: "This keeps the report focused on higher-value findings.",
      suggestedAction: "No action needed.",
      filePaths: [],
    });
  }
}

function buildFilesToReview(findings: Finding[]) {
  const map = new Map<string, { path: string; highestSeverity: FindingSeverity; findingCount: number; category: FindingCategory }>();

  for (const finding of findings.filter((item) => item.severity !== "pass")) {
    for (const path of finding.filePaths) {
      const existing = map.get(path);
      if (!existing) {
        map.set(path, {
          path,
          highestSeverity: finding.severity,
          findingCount: 1,
          category: finding.category,
        });
      } else {
        existing.findingCount += 1;
        if (severityRank[finding.severity] > severityRank[existing.highestSeverity]) {
          existing.highestSeverity = finding.severity;
          existing.category = finding.category;
        }
      }
    }
  }

  return [...map.values()].sort((a, b) => severityRank[b.highestSeverity] - severityRank[a.highestSeverity] || b.findingCount - a.findingCount);
}

function readinessScore(findings: Finding[]) {
  const penalty = findings.reduce((total, finding) => {
    if (finding.severity === "review") return total + 3;
    if (finding.severity === "warning") return total + 8;
    if (finding.severity === "critical") return total + 18;
    return total;
  }, 0);

  return Math.max(0, Math.min(100, 100 - penalty));
}

export function scanProject(project: ProjectInput): ScanReport {
  const findings: Finding[] = [];
  const stack = detectStack(project.files);

  addFinding(findings, {
    ruleId: "stack-detected",
    category: "Project type detection",
    severity: stack.confidence === "Low" ? "review" : "pass",
    title: `${stack.framework} detected`,
    plainEnglishSummary: `Barry detected ${stack.framework} with ${stack.confidence.toLowerCase()} confidence.`,
    whyItMatters: "Framework detection controls which checks Barry can run with confidence.",
    suggestedAction: stack.confidence === "Low" ? "Confirm the uploaded folder is the project root." : "No action needed.",
    filePaths: findFile(project.files, "package.json") ? [findFile(project.files, "package.json")!.path] : [],
  });

  addProjectSetupFindings(project.files, findings);
  addEnvironmentFindings(project.files, findings);
  addDeploymentFindings(project.files, findings, stack);
  addRouteFindings(project.files, findings);
  addHygieneFindings(project.files, findings);

  return {
    projectName: project.name,
    scanTime: new Date().toISOString(),
    detectedStack: stack,
    fileCount: project.files.length,
    readinessScore: readinessScore(findings),
    findings,
    filesToReview: buildFilesToReview(findings),
  };
}
