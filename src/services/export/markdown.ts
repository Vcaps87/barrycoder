import type { Finding, FindingSeverity, ScanReport } from "../../scanner/types";

function findingsBySeverity(report: ScanReport, severity: FindingSeverity) {
  return report.findings.filter((finding) => finding.severity === severity);
}

const severityRank: Record<FindingSeverity, number> = {
  critical: 4,
  warning: 3,
  review: 2,
  pass: 1,
};

export function formatLineReferences(finding: Finding) {
  return finding.lineReferences?.map((reference) => `${reference.filePath}:${reference.line}`).join(", ") ?? "";
}

function formatFindingBlock(finding: Finding, headingLevel = "###") {
  return `${headingLevel} ${finding.title}

Severity: ${finding.severity}
Category: ${finding.category}
Files: ${finding.filePaths.join(", ") || "No specific file"}
Lines: ${formatLineReferences(finding) || "No line reference"}
Safe details: ${finding.safeDetails?.join("; ") || "No additional safe details"}

What Barry detected:
${finding.plainEnglishSummary}

Why this matters:
${finding.whyItMatters}

Suggested action:
${finding.suggestedAction}`;
}

function priorityFindings(report: ScanReport) {
  return report.findings
    .filter((finding) => finding.severity !== "pass")
    .sort((a, b) => severityRank[b.severity] - severityRank[a.severity])
    .slice(0, 3);
}

export function buildFindingPrompt(finding: Finding) {
  return `# Barry Coder Finding

Finding: ${finding.title}
Severity: ${finding.severity}
Category: ${finding.category}
Files: ${finding.filePaths.join(", ") || "No specific file"}
Lines: ${formatLineReferences(finding) || "No line reference"}
Safe details: ${finding.safeDetails?.join("; ") || "No additional safe details"}

What Barry detected:
${finding.plainEnglishSummary}

Why this matters:
${finding.whyItMatters}

Suggested action:
${finding.suggestedAction}

Constraints:
- Review only the files and lines listed above unless you explain why more context is needed.
- Do not make unrelated changes.
- Do not expose or print secret values.
- If editing environment examples, use placeholder values only.
- Explain proposed edits before changing files.`;
}

export function buildAssistantSummary(report: ScanReport, destination = "coding assistant") {
  const issues = report.findings.filter((finding) => finding.severity !== "pass").slice(0, 12);

  return `# Barry Coder Preflight Summary

Project: ${report.projectName}
Detected stack: ${report.detectedStack.framework} (${report.detectedStack.language})
Readiness score: ${report.readinessScore}/100
Scan time: ${new Date(report.scanTime).toLocaleString()}

## Issues to review

${
  issues.length
    ? issues
        .map(
          (finding, index) => `### ${index + 1}. ${finding.title}
File: ${finding.filePaths.join(", ") || "No specific file"}
Lines: ${formatLineReferences(finding) || "No line reference"}
Details: ${finding.safeDetails?.join("; ") || "No additional safe details"}
Why this matters: ${finding.whyItMatters}
Suggested action: ${finding.suggestedAction}`,
        )
        .join("\n\n")
    : "No review or warning findings were detected."
}

## Constraints for the ${destination}

- Review the listed findings only.
- Do not make unrelated changes.
- Explain proposed edits before changing files.
- Preserve existing authentication, payment and database behaviour unless directly relevant.
- Run appropriate tests after any amendment.`;
}

export function buildMarkdownReport(report: ScanReport) {
  const sections: FindingSeverity[] = ["warning", "review", "pass"];
  const priorities = priorityFindings(report);

  return `# Barry Coder Preflight Report

## Summary

- Project: ${report.projectName}
- Detected stack: ${report.detectedStack.framework}
- Language: ${report.detectedStack.language}
- Runtime: ${report.detectedStack.runtime}
- Scan time: ${new Date(report.scanTime).toLocaleString()}
- Files scanned after exclusions: ${report.fileCount}
- Readiness score: ${report.readinessScore}/100

## Privacy Note

Barry Coder analysed this project locally in your browser. The default Preflight scan does not upload source code. This export includes file paths, line references, variable names and summaries, but it should still be reviewed before sharing.

## Priority Actions

${
  priorities.length
    ? priorities.map((finding, index) => formatFindingBlock(finding, `### ${index + 1}.`)).join("\n\n")
    : "Barry did not find warning or review findings in this scan."
}

## Findings By Severity

${sections
  .map(
    (severity) => `### ${severity[0].toUpperCase()}${severity.slice(1)}

${findingsBySeverity(report, severity)
  .map((finding) => formatFindingBlock(finding, "####"))
  .join("\n\n")}`,
  )
  .join("\n\n")}

## Copy Into Coding Assistant

${buildAssistantSummary(report)}`;
}

export function downloadMarkdown(report: ScanReport) {
  const blob = new Blob([buildMarkdownReport(report)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${report.projectName || "barry-coder"}-preflight-report.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
