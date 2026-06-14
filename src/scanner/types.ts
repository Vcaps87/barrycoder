export type ProjectFile = {
  path: string;
  size: number;
  content: string;
};

export type ProjectInput = {
  name: string;
  files: ProjectFile[];
};

export type FindingSeverity = "pass" | "review" | "warning" | "critical";

export type FindingCategory =
  | "Project setup"
  | "Project type detection"
  | "Environment variables"
  | "Deployment risks"
  | "Route mismatches"
  | "Code hygiene";

export type Finding = {
  id: string;
  ruleId: string;
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  plainEnglishSummary: string;
  whyItMatters: string;
  suggestedAction: string;
  filePaths: string[];
  lineReferences?: Array<{ filePath: string; line: number }>;
  safeDetails?: string[];
  safeToIncludeInExport: boolean;
};

export type DetectedStack = {
  framework: string;
  runtime: string;
  language: string;
  confidence: "High" | "Medium" | "Low";
  scripts: Record<string, string>;
};

export type ScanReport = {
  projectName: string;
  scanTime: string;
  detectedStack: DetectedStack;
  fileCount: number;
  readinessScore: number;
  findings: Finding[];
  filesToReview: Array<{
    path: string;
    highestSeverity: FindingSeverity;
    findingCount: number;
    category: FindingCategory;
  }>;
};
