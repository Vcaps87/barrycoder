import type { ProjectFile, ProjectInput } from "../../scanner/types";

export type EnvSeverity = "missing" | "warning" | "review" | "ok";

export type EnvVariableRow = {
  name: string;
  status: EnvSeverity;
  source: "Referenced" | "Documented" | "Referenced and documented" | "Provider expected";
  files: string[];
  lineReferences: Array<{ filePath: string; line: number }>;
  note: string;
};

export type EnvFinding = {
  title: string;
  severity: EnvSeverity;
  summary: string;
  action: string;
  files: string[];
};

export type ProviderChecklistItem = {
  provider: string;
  status: EnvSeverity;
  expectedVariables: string[];
  presentVariables: string[];
  note: string;
};

export type EnvDoctorReport = {
  projectName: string;
  scanTime: string;
  counts: Record<EnvSeverity, number>;
  variables: EnvVariableRow[];
  findings: EnvFinding[];
  providers: ProviderChecklistItem[];
  hardcodedUrls: Array<{ filePath: string; line: number; kind: "localhost" | "development URL" }>;
  summary: string;
};

const sourceExtensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

function isSourceFile(path: string) {
  return sourceExtensions.some((extension) => path.toLowerCase().endsWith(extension));
}

function lineForIndex(content: string, index: number) {
  return content.slice(0, index).split(/\r?\n/).length;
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
    };
  } catch {
    return null;
  }
}

function referencedEnv(files: ProjectFile[]) {
  const refs = new Map<string, Map<string, Set<number>>>();
  const envPattern = /(?:process\.env\.|import\.meta\.env\.)([A-Z0-9_]+)/g;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(envPattern)) {
      const name = match[1];
      if (!refs.has(name)) {
        refs.set(name, new Map());
      }
      const filesForName = refs.get(name);
      if (!filesForName?.has(file.path)) {
        filesForName?.set(file.path, new Set());
      }
      filesForName?.get(file.path)?.add(lineForIndex(file.content, match.index ?? 0));
    }
  }

  return refs;
}

function documentedEnv(files: ProjectFile[]) {
  const docs = new Map<string, Array<{ filePath: string; line: number; valueLooksReal: boolean }>>();
  const duplicates: string[] = [];

  for (const file of files.filter((item) => item.path.toLowerCase().endsWith(".env.example"))) {
    const seenInFile = new Set<string>();
    for (const [index, line] of file.content.split(/\r?\n/).entries()) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
        continue;
      }
      const [namePart, ...valueParts] = trimmed.split("=");
      const name = namePart.trim();
      const value = valueParts.join("=").trim();
      const valueLooksReal =
        value.length > 0 && !/^(changeme|example|your-|placeholder|xxx|todo|replace-me)$/i.test(value) && value.length > 12;

      if (seenInFile.has(name) || docs.has(name)) {
        duplicates.push(name);
      }
      seenInFile.add(name);
      docs.set(name, [...(docs.get(name) ?? []), { filePath: file.path, line: index + 1, valueLooksReal }]);
    }
  }

  return { docs, duplicates: unique(duplicates) };
}

function refsToFiles(refs: Map<string, Map<string, Set<number>>>, name: string) {
  return [...(refs.get(name)?.keys() ?? [])];
}

function refsToLines(refs: Map<string, Map<string, Set<number>>>, name: string) {
  return [...(refs.get(name)?.entries() ?? [])].flatMap(([filePath, lines]) =>
    [...lines].map((line) => ({ filePath, line })),
  );
}

function isSecretLike(name: string) {
  return /(SECRET|TOKEN|KEY|PASSWORD|PRIVATE|JWT|DSN)/i.test(name);
}

function publicSecretNames(names: string[]) {
  return names.filter((name) => /^(NEXT_PUBLIC_|VITE_)/.test(name) && isSecretLike(name));
}

function normalizeEnvName(name: string) {
  return name.replace(/^(NEXT_PUBLIC_|VITE_)/, "").replace(/_/g, "");
}

function typoPairs(names: string[]) {
  const pairs: string[] = [];
  for (const name of names) {
    for (const other of names) {
      if (name >= other) {
        continue;
      }
      const a = normalizeEnvName(name);
      const b = normalizeEnvName(other);
      if (a === b || (Math.abs(a.length - b.length) <= 2 && (a.includes(b) || b.includes(a)))) {
        pairs.push(`${name} / ${other}`);
      }
    }
  }
  return pairs;
}

function hardcodedUrls(files: ProjectFile[]) {
  const matches: EnvDoctorReport["hardcodedUrls"] = [];
  const urlPattern = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|[^\s"'`)>]+)/g;

  for (const file of files.filter((item) => isSourceFile(item.path))) {
    for (const match of file.content.matchAll(urlPattern)) {
      const value = match[0];
      const isLocalhost = /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(value);
      const isDev = /(\.local|\.test|ngrok-free\.app|vercel\.app|example\.com)/i.test(value);
      if (isLocalhost || isDev) {
        matches.push({
          filePath: file.path,
          line: lineForIndex(file.content, match.index ?? 0),
          kind: isLocalhost ? "localhost" : "development URL",
        });
      }
    }
  }

  return matches;
}

function providerChecklist(files: ProjectFile[], allNames: string[]) {
  const packageJson = parsePackageJson(files);
  const deps = Object.keys({
    ...(packageJson?.dependencies ?? {}),
    ...(packageJson?.devDependencies ?? {}),
  });
  const haystack = [...deps, ...allNames].join(" ");
  const providers: Array<{ provider: string; match: RegExp; expected: string[] }> = [
    { provider: "Supabase", match: /(supabase|SUPABASE)/, expected: ["SUPABASE_URL", "SUPABASE_ANON_KEY"] },
    { provider: "Stripe", match: /(stripe|STRIPE)/, expected: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] },
    { provider: "OpenAI", match: /(openai|OPENAI)/, expected: ["OPENAI_API_KEY"] },
    { provider: "Anthropic", match: /(anthropic|ANTHROPIC)/, expected: ["ANTHROPIC_API_KEY"] },
    { provider: "Resend", match: /(resend|RESEND)/, expected: ["RESEND_API_KEY"] },
    { provider: "Database", match: /(prisma|postgres|pg|DATABASE_URL)/, expected: ["DATABASE_URL"] },
  ];

  return providers
    .filter((provider) => provider.match.test(haystack))
    .map((provider) => {
      const presentVariables = provider.expected.filter((name) => allNames.includes(name));
      const missing = provider.expected.filter((name) => !allNames.includes(name));
      return {
        provider: provider.provider,
        status: missing.length ? "review" : "ok",
        expectedVariables: provider.expected,
        presentVariables,
        note: missing.length
          ? `Review whether this project needs: ${missing.join(", ")}.`
          : "Expected provider variables are documented or referenced.",
      } satisfies ProviderChecklistItem;
    });
}

function addFinding(findings: EnvFinding[], finding: EnvFinding) {
  findings.push({ ...finding, files: unique(finding.files) });
}

function statusRank(status: EnvSeverity) {
  return { warning: 4, missing: 3, review: 2, ok: 1 }[status];
}

export function buildEnvDoctorReport(project: ProjectInput): EnvDoctorReport {
  const refs = referencedEnv(project.files);
  const { docs, duplicates } = documentedEnv(project.files);
  const referencedNames = [...refs.keys()];
  const documentedNames = [...docs.keys()];
  const allNames = unique([...referencedNames, ...documentedNames]);
  const findings: EnvFinding[] = [];
  const variables: EnvVariableRow[] = [];
  const urls = hardcodedUrls(project.files);

  const missing = referencedNames.filter((name) => !docs.has(name));
  const unused = documentedNames.filter((name) => !refs.has(name));
  const publicSecrets = publicSecretNames(allNames);
  const realValueNames = documentedNames.filter((name) => docs.get(name)?.some((entry) => entry.valueLooksReal));
  const typoCandidates = typoPairs(allNames);

  if (missing.length) {
    addFinding(findings, {
      title: "Referenced variables missing from .env.example",
      severity: "missing",
      summary: `${missing.length} variable name${missing.length === 1 ? " is" : "s are"} used in code but not documented.`,
      action: `Add placeholder entries for: ${missing.join(", ")}.`,
      files: missing.flatMap((name) => refsToFiles(refs, name)),
    });
  }

  if (unused.length) {
    addFinding(findings, {
      title: "Documented variables may be unused",
      severity: "review",
      summary: `${unused.length} name${unused.length === 1 ? " appears" : "s appear"} in .env.example but not in source references.`,
      action: `Confirm whether these are still needed: ${unused.join(", ")}.`,
      files: unused.flatMap((name) => docs.get(name)?.map((entry) => entry.filePath) ?? []),
    });
  }

  if (duplicates.length) {
    addFinding(findings, {
      title: "Duplicate environment variable names",
      severity: "review",
      summary: `Barry found duplicated names in env documentation: ${duplicates.join(", ")}.`,
      action: "Keep one clear entry for each variable and remove stale duplicates.",
      files: duplicates.flatMap((name) => docs.get(name)?.map((entry) => entry.filePath) ?? []),
    });
  }

  if (typoCandidates.length) {
    addFinding(findings, {
      title: "Possible typo variants",
      severity: "review",
      summary: `Similar variable names may be accidental variants: ${typoCandidates.join(", ")}.`,
      action: "Confirm the intended spelling and update references/documentation to match.",
      files: [],
    });
  }

  if (publicSecrets.length) {
    addFinding(findings, {
      title: "Likely secrets exposed to the browser",
      severity: "warning",
      summary: `Public browser variable names look secret-like: ${publicSecrets.join(", ")}.`,
      action: "Move true secrets to server-only variables and keep public variables for non-secret values.",
      files: publicSecrets.flatMap((name) => [...refsToFiles(refs, name), ...(docs.get(name)?.map((entry) => entry.filePath) ?? [])]),
    });
  }

  if (realValueNames.length) {
    addFinding(findings, {
      title: ".env.example may contain real values",
      severity: "warning",
      summary: `These documented names have real-looking example values: ${realValueNames.join(", ")}.`,
      action: "Replace values with safe placeholders. Barry never includes the actual values in this report.",
      files: realValueNames.flatMap((name) => docs.get(name)?.map((entry) => entry.filePath) ?? []),
    });
  }

  if (urls.length) {
    addFinding(findings, {
      title: "Hard-coded local or development URLs",
      severity: "warning",
      summary: `${urls.length} URL reference${urls.length === 1 ? "" : "s"} should be moved to environment configuration.`,
      action: "Replace local/development URLs with documented environment variable names.",
      files: urls.map((url) => url.filePath),
    });
  }

  for (const name of allNames) {
    const referenced = refs.has(name);
    const documented = docs.has(name);
    const hasPublicSecret = publicSecrets.includes(name);
    const hasRealValue = realValueNames.includes(name);
    const isDuplicate = duplicates.includes(name);
    let status: EnvSeverity = "ok";
    let note = "Referenced and documented.";

    if (referenced && !documented) {
      status = "missing";
      note = "Used in code but missing from .env.example.";
    } else if (hasPublicSecret || hasRealValue) {
      status = "warning";
      note = hasPublicSecret ? "Public browser variable name looks secret-like." : ".env.example value looks real; use a placeholder.";
    } else if (!referenced && documented) {
      status = "review";
      note = "Documented but not detected in source references.";
    } else if (isDuplicate) {
      status = "review";
      note = "Duplicate documentation entry detected.";
    }

    const docLines = docs.get(name)?.map((entry) => ({ filePath: entry.filePath, line: entry.line })) ?? [];
    variables.push({
      name,
      status,
      source: referenced && documented ? "Referenced and documented" : referenced ? "Referenced" : "Documented",
      files: unique([...refsToFiles(refs, name), ...docLines.map((entry) => entry.filePath)]),
      lineReferences: [...refsToLines(refs, name), ...docLines],
      note,
    });
  }

  const providers = providerChecklist(project.files, allNames);
  for (const provider of providers.filter((item) => item.status !== "ok")) {
    addFinding(findings, {
      title: `${provider.provider} environment variables need review`,
      severity: "review",
      summary: provider.note,
      action: `Confirm required ${provider.provider} variables and add placeholder entries to .env.example.`,
      files: [],
    });
  }

  const counts: Record<EnvSeverity, number> = { missing: 0, warning: 0, review: 0, ok: 0 };
  for (const variable of variables) {
    counts[variable.status] += 1;
  }
  for (const provider of providers) {
    counts[provider.status] += 1;
  }

  const sortedVariables = variables.sort((a, b) => statusRank(b.status) - statusRank(a.status) || a.name.localeCompare(b.name));
  const sortedFindings = findings.sort((a, b) => statusRank(b.severity) - statusRank(a.severity) || a.title.localeCompare(b.title));

  return {
    projectName: project.name,
    scanTime: new Date().toISOString(),
    counts,
    variables: sortedVariables,
    findings: sortedFindings,
    providers,
    hardcodedUrls: urls,
    summary:
      sortedFindings.length > 0
        ? `Barry found ${sortedFindings.length} environment configuration area${sortedFindings.length === 1 ? "" : "s"} to review. Start with warnings and missing variables before deploying.`
        : "Barry did not find environment variable issues in this project.",
  };
}

function variableLine(variable: EnvVariableRow) {
  const lines = variable.lineReferences.map((reference) => `${reference.filePath}:${reference.line}`).join(", ") || "No lines";
  return `- ${variable.name} (${variable.status}) - ${variable.note} Lines: ${lines}`;
}

export function buildEnvDoctorMarkdown(report: EnvDoctorReport) {
  return `# Barry Coder Env Doctor Report

## Summary

- Project: ${report.projectName}
- Generated: ${new Date(report.scanTime).toLocaleString()}
- Missing: ${report.counts.missing}
- Warnings: ${report.counts.warning}
- Review: ${report.counts.review}
- OK: ${report.counts.ok}

${report.summary}

## Findings

${
  report.findings.length
    ? report.findings
        .map(
          (finding) => `### ${finding.title}

Severity: ${finding.severity}
Files: ${finding.files.join(", ") || "Project-wide"}

${finding.summary}

Suggested action:
${finding.action}`,
        )
        .join("\n\n")
    : "No environment findings detected."
}

## Variables

${report.variables.length ? report.variables.map(variableLine).join("\n") : "- No environment variable names detected"}

## Provider Checklist

${
  report.providers.length
    ? report.providers
        .map(
          (provider) =>
            `- ${provider.provider}: ${provider.status}. Expected: ${provider.expectedVariables.join(", ")}. Present: ${provider.presentVariables.join(", ") || "none"}. ${provider.note}`,
        )
        .join("\n")
    : "- No common providers detected"
}

## Privacy Note

Barry reports environment variable names, file paths and safe summaries only. Secret values and raw .env values are not included.`;
}

export function downloadEnvDoctorMarkdown(report: EnvDoctorReport) {
  const blob = new Blob([buildEnvDoctorMarkdown(report)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.projectName || "barry-coder"}-env-doctor-report.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
