import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clipboard,
  Code2,
  Download,
  FileArchive,
  FileText,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe2,
  KeyRound,
  LayoutDashboard,
  Link2,
  ListFilter,
  Lock,
  Map,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Upload,
  Wrench,
} from "lucide-react";
import { BrandLogo } from "../components/layout/BrandLogo";
import { ThemePicker } from "../components/theme/ThemePicker";
import {
  applyTheme,
  getSavedTheme,
  hasSavedThemePreference,
  themePreferenceStorageKey,
  themeStorageKey,
  themes,
  type PastelTheme,
} from "../components/theme/themes";
import {
  buildBugBundleReport,
  downloadBugBundleMarkdown,
  type BugBundleFile,
  type BugBundleReport,
  type BugCause,
} from "../features/bugBundle/bugBundle";
import {
  buildEnvDoctorReport,
  downloadEnvDoctorMarkdown,
  type EnvDoctorReport,
  type EnvFinding,
  type EnvSeverity,
  type EnvVariableRow,
  type ProviderChecklistItem,
} from "../features/envDoctor/envDoctor";
import { downloadDemoProjectZip } from "../features/demoPack/demoProjectZip";
import { sampleReport } from "../features/preflight/sampleReport";
import {
  buildProjectMap,
  downloadProjectMapMarkdown,
  type ProjectMap as ProjectMapReport,
  type ProjectMapKeyFile,
  type ProjectMapRoute,
} from "../features/projectMap/projectMap";
import {
  buildRouteCheckReport,
  downloadRouteCheckMarkdown,
  type BackendRoute,
  type FrontendCall,
  type RouteCheckReport,
  type RouteFinding,
  type RouteStatus,
} from "../features/routeCheck/routeCheck";
import { readFolderProject, readZipProject } from "../scanner/fileReader";
import { scanProject } from "../scanner/scanProject";
import type { Finding, FindingCategory, FindingSeverity, ProjectInput, ScanReport } from "../scanner/types";
import { buildAssistantSummary, buildFindingPrompt, downloadMarkdown, formatLineReferences } from "../services/export/markdown";

type View =
  | "scan"
  | "project-map"
  | "env-doctor"
  | "route-check"
  | "bug-bundle"
  | "landing"
  | "features"
  | "faq"
  | "dashboard"
  | "settings";
type ScanStatus = "idle" | "reading" | "checking" | "complete" | "error";
type SeverityFilter = "all" | FindingSeverity;
type CategoryFilter = "All categories" | FindingCategory;

const categories: FindingCategory[] = [
  "Project type detection",
  "Environment variables",
  "Deployment risks",
  "Route mismatches",
  "Code hygiene",
];

const toolItems: Array<{ label: string; detail: string; icon: typeof Gauge; ready: boolean; view?: View }> = [
  { label: "Preflight", detail: "Deployment readiness", icon: Gauge, ready: true, view: "scan" },
  { label: "Project Map", detail: "Understand your codebase", icon: Map, ready: true, view: "project-map" },
  { label: "Env Doctor", detail: "Environment diagnostics", icon: KeyRound, ready: true, view: "env-doctor" },
  { label: "Route Check", detail: "API and route validation", icon: Search, ready: true, view: "route-check" },
  { label: "Bug Bundle", detail: "Debug packs in seconds", icon: Wrench, ready: true, view: "bug-bundle" },
];

function severityLabel(severity: FindingSeverity) {
  return severity[0].toUpperCase() + severity.slice(1);
}

function countBySeverity(report: ScanReport, severity: FindingSeverity) {
  return report.findings.filter((finding) => finding.severity === severity).length;
}

function scanStatusText(status: ScanStatus) {
  if (status === "reading") return "Reading project files locally...";
  if (status === "checking") return "Running Preflight checks...";
  if (status === "complete") return "Scan completed";
  return "";
}

const severityPriority: Record<FindingSeverity, number> = {
  critical: 4,
  warning: 3,
  review: 2,
  pass: 1,
};

function statusForScore(score: number) {
  if (score >= 85) return "Looks good";
  if (score >= 70) return "Good";
  if (score >= 50) return "Needs attention";
  return "Review before deploy";
}

function IconForCategory({ category }: { category: FindingCategory }) {
  const Icon =
    category === "Project type detection"
      ? Code2
      : category === "Environment variables"
        ? KeyRound
        : category === "Deployment risks"
          ? ShieldAlert
          : category === "Route mismatches"
            ? Link2
            : ListFilter;
  return <Icon size={26} />;
}

function ShellNav({
  view,
  setView,
}: {
  view: View;
  setView: (view: View) => void;
}) {
  return (
    <header className="topbar">
      <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to landing page">
        <BrandLogo compact />
      </button>
      <nav className="topnav" aria-label="Primary">
        <button className={view === "dashboard" ? "nav-active" : ""} type="button" onClick={() => setView("dashboard")}>
          Tools
        </button>
        <button className={view === "settings" ? "nav-active" : ""} type="button" onClick={() => setView("settings")}>
          Settings
        </button>
      </nav>
      <button className="button button-dark" type="button" onClick={() => setView("scan")}>
        <Plus size={17} />
        New Scan
      </button>
    </header>
  );
}

function SidebarFishMark() {
  return (
    <div className="sidebar-logo-fill" aria-hidden="true">
      <img src="/fish.png" alt="" />
    </div>
  );
}

function MarketingHeader({ currentView, setView }: { currentView: View; setView: (view: View) => void }) {
  return (
    <header className="landing-header">
      <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
        <BrandLogo compact />
      </button>
      <nav className="landing-links" aria-label="Landing">
        <button className={currentView === "features" ? "nav-active" : ""} type="button" onClick={() => setView("features")}>
          Features
        </button>
        <button type="button" onClick={() => setView("landing")}>
          How it works
        </button>
        <button className={currentView === "faq" ? "nav-active" : ""} type="button" onClick={() => setView("faq")}>
          FAQ
        </button>
      </nav>
      <div className="landing-actions">
        <button className="button button-dark" type="button" onClick={() => setView("scan")}>
          Run a free scan
        </button>
      </div>
    </header>
  );
}

function LandingPage({
  setView,
  onZipDrop,
}: {
  setView: (view: View) => void;
  onZipDrop: (file: File) => void;
}) {
  const landingZipInputRef = useRef<HTMLInputElement>(null);

  function handleLandingDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) {
      onZipDrop(file);
    }
  }

  return (
    <main className="landing">
      <MarketingHeader currentView="landing" setView={setView} />

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Local • Private • Read-only</span>
          <h1 className="hero-title">
            <span>Understand Your</span>
            <span>Code Before You</span>
            <span>Ship It</span>
          </h1>
          <p>
            Vibe-coded an app? Barry checks your project before you ship. Drop in a ZIP locally to find env issues,
            route mismatches, deployment risks and safer next prompts for your AI coding assistant.
          </p>
          <p className="privacy-line">
            <Lock size={16} /> Your project stays in your browser. The default scan does not upload source code.
          </p>
          <button
            className="upload-hero"
            type="button"
            onClick={() => landingZipInputRef.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleLandingDrop}
          >
            <span className="upload-circle">
              <Upload size={34} />
            </span>
            <strong>Choose your project ZIP</strong>
            <span>Drag and drop your .zip file, or click to browse</span>
          </button>
          <div className="demo-pack-card">
            <div>
              <strong>Want to test Barry first?</strong>
              <span>Download a messy demo project with safe fake issues for every tool.</span>
            </div>
            <button className="button button-ghost compact" type="button" onClick={() => void downloadDemoProjectZip()}>
              <Download size={16} />
              Download demo ZIP
            </button>
          </div>
          <input
            ref={landingZipInputRef}
            className="hidden-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                onZipDrop(file);
              }
            }}
          />
        </div>

        <div className="preview-card">
          <div className="browser-bar">
            <span />
            <span />
            <span />
          </div>
          <div className="preview-head">
            <div className="preview-icon">
              <GitBranch size={25} />
            </div>
            <div>
              <span className="preview-badge">Example scan report</span>
              <h2>Barry Coder Preflight Report</h2>
              <p>Generated locally • my-app.zip • just now</p>
            </div>
            <button className="button button-ghost" type="button" onClick={() => setView("scan")}>
              <Download size={16} />
              Download report
            </button>
          </div>
          <div className="metric-row">
            <Metric value="12" label="Findings" detail="Review items" />
            <Metric value="7" label="Warnings" detail="Should review" />
            <Metric value="3" label="Info" detail="FYI" />
            <div className="small-score">78%</div>
          </div>
          <div className="preview-report-body">
            <div className="preview-findings-list">
              <PreviewFinding title="Environment Variables" detail="Missing variables in .env.example." count="4 issues" />
              <PreviewFinding title="Localhost References" detail="Hardcoded URLs and local dependencies." count="3 issues" icon={<Globe2 />} />
              <PreviewFinding title="Route Mismatches" detail="Potential 404 and method risks." count="2 issues" icon={<GitBranch />} />
              <PreviewFinding title="Deployment Readiness" detail="Build and hosting checks." count="Looks good" icon={<Gauge />} good />
            </div>
            <div className="code-preview" aria-label="Example code finding">
              <div className="code-preview-head">
                <Code2 size={16} />
                <span>src/lib/api.ts</span>
              </div>
              <pre>{`const API_URL = "http://localhost:3000";

await fetch(\`\${API_URL}/api/report/create\`, {
  method: "POST",
});`}</pre>
              <div className="detected-note">
                <AlertTriangle size={15} />
                Barry found a localhost URL and a route to review before shipping.
              </div>
            </div>
          </div>
          <div className="preview-foot">
            <span>Project<br />my-app.zip</span>
            <span>Analyzed<br />just now</span>
            <button className="button button-ghost" type="button" onClick={() => setView("scan")}>
              View full report <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>

      <section className="how-strip" id="how">
        <h2>How Barry Coder works</h2>
        <div className="how-grid">
          <HowStep number="1" icon={<FolderOpen />} title="Choose your project ZIP" text="Choose a ZIP of your code. Everything stays on your machine." />
          <HowStep number="2" icon={<Search />} title="Barry runs local checks" text="Static analysis and smart heuristics scan for common issues." />
          <HowStep number="3" icon={<FileText />} title="Get clarity you can act on" text="Review findings in a clear report and fix what matters." />
        </div>
      </section>

      <section className="value-section" aria-label="Why Barry Coder helps">
        <div className="section-title">
          <span className="eyebrow">Why use Barry first?</span>
          <h2>Get efficient with your time.</h2>
        </div>
        <div className="value-grid">
          <article className="value-card">
            <span className="feature-icon">
              <Gauge size={25} />
            </span>
            <h3>Waste less AI time</h3>
            <p>Stop pasting a whole repo into an AI tool just to find obvious blockers. Barry finds common issues locally first.</p>
          </article>
          <article className="value-card">
            <span className="feature-icon">
              <Clipboard size={25} />
            </span>
            <h3>Prompt better</h3>
            <p>Turn vague requests like “fix my app” into focused prompts with the exact files, risks and priorities to work through.</p>
          </article>
          <article className="value-card">
            <span className="feature-icon">
              <ShieldAlert size={25} />
            </span>
            <h3>Ship safer</h3>
            <p>Catch missing env vars, localhost URLs, route risks and deployment blockers before your AI-built app goes live.</p>
          </article>
        </div>
        <div className="prompt-compare">
          <article>
            <span>Before Barry</span>
            <p>“Here’s my whole repo. Please find what’s wrong and make it deploy.”</p>
          </article>
          <article>
            <span>After Barry</span>
            <p>“Barry found missing env vars, localhost API URLs and a route mismatch. Fix these in priority order.”</p>
          </article>
        </div>
      </section>

      <section className="tool-guide-section" aria-label="Which Barry Coder tool to use">
        <div className="section-title">
          <span className="eyebrow">Which tool should I use?</span>
          <h2>Pick the tool for the problem in front of you.</h2>
        </div>
        <div className="tool-guide-grid">
          {[
            { title: "Preflight", text: "Use before deploying or asking AI why your app will not ship.", icon: Gauge, view: "scan" as View },
            { title: "Project Map", text: "Use when you do not understand what the codebase contains.", icon: Map, view: "project-map" as View },
            { title: "Env Doctor", text: "Use when env vars, API keys or config names are confusing.", icon: KeyRound, view: "env-doctor" as View },
            { title: "Route Check", text: "Use when buttons, forms or fetch calls cannot talk to the backend.", icon: Search, view: "route-check" as View },
            { title: "Bug Bundle", text: "Use when you have an error and need a clean debugging prompt.", icon: Wrench, view: "bug-bundle" as View },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <button className="tool-guide-card" key={tool.title} type="button" onClick={() => setView(tool.view)}>
                <span className="feature-icon">
                  <Icon size={23} />
                </span>
                <strong>{tool.title}</strong>
                <small>{tool.text}</small>
              </button>
            );
          })}
        </div>
      </section>

      <footer className="trust-strip">
        <span><Lock size={17} /> Private by design. Your code never leaves your machine.</span>
        <span>Free local-first tools for people developing with AI.</span>
        <button className="button button-dark" type="button" onClick={() => setView("features")}>
          Explore tools
        </button>
      </footer>
    </main>
  );
}

function FeaturesPage({ setView }: { setView: (view: View) => void }) {
  const features = [
    {
      title: "Preflight",
      use: "Use before deploying or asking AI why your app will not ship.",
      text: "Scans locally for env, route, deployment and code hygiene issues, then creates a readable report and fix prompts.",
      icon: Gauge,
    },
    {
      title: "Project Map",
      use: "Use when you do not understand what the codebase contains.",
      text: "Summarises framework, routes, pages, services, env names, entry points, key files and folder structure.",
      icon: Map,
    },
    {
      title: "Env Doctor",
      use: "Use when env vars, API keys or config names are confusing.",
      text: "Finds missing, unused, duplicated, exposed or provider-specific environment variable problems without showing secret values.",
      icon: KeyRound,
    },
    {
      title: "Route Check",
      use: "Use when buttons, forms or fetch calls cannot talk to the backend.",
      text: "Compares frontend requests with backend routes, methods, API prefixes, route params, base URLs and ports.",
      icon: Search,
    },
    {
      title: "Bug Bundle",
      use: "Use when you have an error and need a clean debugging prompt.",
      text: "Packages an error, reproduction notes and project context into likely causes, files, scripts and a debugging order.",
      icon: Wrench,
    },
  ];

  return (
    <main className="landing marketing-page">
      <MarketingHeader currentView="features" setView={setView} />
      <section className="content-hero">
        <span className="eyebrow">Features</span>
        <h1>Use the right Barry tool for the job.</h1>
        <p>
          Barry is a local-first safety layer for AI-assisted builders: scan, understand, debug, protect changes,
          check risky commands and package better prompts before you ask AI to act.
        </p>
        <div className="content-actions">
          <button className="button button-dark" type="button" onClick={() => setView("scan")}>
            Run a free scan
          </button>
          <button className="button button-ghost" type="button" onClick={() => setView("faq")}>
            Read FAQ
          </button>
        </div>
      </section>
      <section className="feature-grid" id="checks" aria-label="Barry Coder features">
        {features.map((feature) => {
          const Icon = feature.icon;
          return (
            <article className="feature-card" key={feature.title}>
              <span className="feature-icon">
                <Icon size={25} />
              </span>
              <h2>{feature.title}</h2>
              <strong>{feature.use}</strong>
              <p>{feature.text}</p>
            </article>
          );
        })}
      </section>
      <footer className="trust-strip">
        <span><Lock size={17} /> Local-first by default.</span>
        <span>No account required for local tools.</span>
        <span className="pricing-pill">Free toolkit<br /><small>Local-first by default</small></span>
      </footer>
    </main>
  );
}

function FaqPage({ setView }: { setView: (view: View) => void }) {
  const faqs = [
    {
      question: "Does Barry upload my code?",
      answer: "No. The MVP reads your ZIP or folder in the browser and runs the default scan locally. Reports avoid secret values and focus on file names, categories and safe summaries.",
    },
    {
      question: "What is Barry Coder for?",
      answer: "Barry helps AI-assisted builders understand a project before changing or shipping it. It catches common configuration, route, environment and deployment risks.",
    },
    {
      question: "What project types does it support?",
      answer: "The MVP is tuned for modern web projects, especially React, Vite, Next-style structures, JavaScript and TypeScript apps, with general checks for common project files.",
    },
    {
      question: "Can I use the report with Cursor, ChatGPT or another coding tool?",
      answer: "Yes. Barry creates copyable fix prompts and a Markdown report so you can hand specific context to your coding assistant without dumping the entire project.",
    },
    {
      question: "Does Barry save my projects?",
      answer: "No. This free version does not create accounts or save projects. Chosen files are read in your browser for the current session so you can export reports yourself.",
    },
    {
      question: "Is Barry free?",
      answer: "Yes. This version is a free local-first toolkit. There is no subscription, no account system and no hosted project storage.",
    },
  ];

  return (
    <main className="landing marketing-page">
      <MarketingHeader currentView="faq" setView={setView} />
      <section className="content-hero content-hero-narrow">
        <span className="eyebrow">FAQ</span>
        <h1>Questions Barry should answer before you trust the scan.</h1>
        <p>Short, plain answers about privacy, scope, project support and what the MVP does today.</p>
      </section>
      <section className="faq-list" aria-label="Frequently asked questions">
        {faqs.map((faq) => (
          <article className="faq-item" key={faq.question}>
            <h2>{faq.question}</h2>
            <p>{faq.answer}</p>
          </article>
        ))}
      </section>
      <footer className="trust-strip">
        <span><Lock size={17} /> Your project stays in your browser.</span>
        <span>Use Barry before you ship it.</span>
        <button className="button button-dark" type="button" onClick={() => setView("scan")}>
          Run a free scan
        </button>
      </footer>
    </main>
  );
}

function Metric({ value, label, detail }: { value: string; label: string; detail: string }) {
  return (
    <div className="metric">
      <strong>{value}</strong>
      <span>{label}</span>
      <small>{detail}</small>
    </div>
  );
}

function PreviewFinding({
  title,
  detail,
  count,
  icon,
  good,
}: {
  title: string;
  detail: string;
  count: string;
  icon?: ReactNode;
  good?: boolean;
}) {
  return (
    <div className="preview-finding">
      <span className="preview-finding-icon">{icon ?? <Code2 />}</span>
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      <em className={good ? "chip chip-pass" : "chip chip-review"}>{count}</em>
      <ChevronRight size={18} />
    </div>
  );
}

function HowStep({ number, icon, title, text }: { number: string; icon: ReactNode; title: string; text: string }) {
  return (
    <article className="how-step">
      <span className="step-number">{number}</span>
      <div className="how-icon">{icon}</div>
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </article>
  );
}

function PreflightPage({
  setView,
  initialZipFile,
  onInitialZipConsumed,
}: {
  setView: (view: View) => void;
  initialZipFile?: File | null;
  onInitialZipConsumed: () => void;
}) {
  const [project, setProject] = useState<ProjectInput | null>(null);
  const [report, setReport] = useState<ScanReport>(sampleReport);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState("");
  const [openCategory, setOpenCategory] = useState<FindingCategory>("Environment variables");
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("All categories");
  const [assistantTarget, setAssistantTarget] = useState("Cursor");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const realReport = status === "complete";
  const scanInProgress = status === "reading" || status === "checking";

  async function handleZipFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setStatus("reading");
      const parsed = await readZipProject(file);
      setProject(parsed);
      setStatus("checking");
      const nextReport = scanProject(parsed);
      setReport(nextReport);
      setStatus("complete");
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not read that ZIP file.");
    }
  }

  useEffect(() => {
    if (!initialZipFile) {
      return;
    }

    void handleZipFile(initialZipFile).finally(onInitialZipConsumed);
  }, [initialZipFile]);

  async function handleFolder(files?: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      setError("");
      setStatus("reading");
      const parsed = await readFolderProject(files);
      setProject(parsed);
      setStatus("checking");
      const nextReport = scanProject(parsed);
      setReport(nextReport);
      setStatus("complete");
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not read that folder.");
    }
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void handleZipFile(event.dataTransfer.files[0]);
  }

  async function copyAssistantSummary() {
    await navigator.clipboard.writeText(buildAssistantSummary(report, assistantTarget));
  }

  const warningCount = countBySeverity(report, "warning");
  const reviewCount = countBySeverity(report, "review");
  const passCount = countBySeverity(report, "pass");
  const filteredFindings = report.findings.filter((finding) => {
    const severityMatches = severityFilter === "all" || finding.severity === severityFilter;
    const categoryMatches = categoryFilter === "All categories" || finding.category === categoryFilter;
    return severityMatches && categoryMatches;
  });
  const visibleCategories = categories.filter((category) => filteredFindings.some((finding) => finding.category === category));

  return (
    <div className="workspace">
      <ShellNav view="scan" setView={setView} />
      <main className="preflight-grid">
        <aside className="workflow-rail">
          <h1>Run a Preflight Scan</h1>
          <p>Analyze your project for issues before you deploy.</p>

          <WorkflowStep number="1" icon={<Upload />} title="Choose your project ZIP">
            <p>Choose a ZIP file of your project or drag and drop it here.</p>
            <div
              className="drop-target"
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleDrop}
              role="button"
              tabIndex={0}
              onClick={() => zipInputRef.current?.click()}
            >
              <FileArchive size={24} />
              <span>{project ? `${project.name} • ${project.files.length} files scanned` : "Choose your project ZIP"}</span>
            </div>
            <button className="text-link" type="button" onClick={() => folderInputRef.current?.click()}>
              Choose a local folder instead
            </button>
            <input
              ref={zipInputRef}
              className="hidden-input"
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => void handleZipFile(event.target.files?.[0])}
            />
            <input
              ref={folderInputRef}
              className="hidden-input"
              type="file"
              multiple
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(event) => void handleFolder(event.target.files)}
            />
          </WorkflowStep>

          <WorkflowStep number="2" icon={<Search />} title="Scan locally">
            <p>We’ll analyze your code, config, and environment for potential issues.</p>
            <button
              className="button button-dark rail-action"
              type="button"
              disabled={!project || scanInProgress}
              onClick={() => {
                if (project) {
                  setStatus("checking");
                  const nextReport = scanProject(project);
                  setReport(nextReport);
                  setStatus("complete");
                }
              }}
            >
              <Play size={17} />
              {scanInProgress ? "Scanning..." : "Start scan"}
            </button>
            {scanInProgress ? <span className="progress-line"><Search size={16} /> {scanStatusText(status)}</span> : null}
            {realReport ? <span className="complete-line"><CheckCircle2 size={16} /> Scan completed</span> : null}
            {status === "error" ? <span className="error-line">{error}</span> : null}
          </WorkflowStep>

          <WorkflowStep number="3" icon={<FileText />} title="Export report">
            <p>Download your preflight report or copy a remediation summary.</p>
            <div className="rail-actions">
              <button className="button button-ghost" type="button" onClick={() => downloadMarkdown(report)} disabled={!realReport}>
                <Download size={17} />
                Download report
              </button>
              <button className="button icon-button" type="button" onClick={copyAssistantSummary} aria-label="Copy summary" disabled={!realReport}>
                <Link2 size={17} />
              </button>
            </div>
          </WorkflowStep>

          <div className="rail-tool-switcher" aria-label="Other Barry Coder tools">
            <strong>Other tools</strong>
            <div>
              {toolItems.filter((item) => item.view !== "scan").map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.label} type="button" onClick={() => item.view && setView(item.view)}>
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="privacy-card">
            <span className="privacy-icon"><Lock size={26} /></span>
            <div>
              <strong>Your code stays in your browser</strong>
              <p>We never upload your files. Analysis runs locally on your machine.</p>
            </div>
          </div>
        </aside>

        <section className="report-panel">
          <div className="report-head">
            <div>
              <h2>Barry Coder Preflight Report</h2>
              <p>
                {report.projectName} • {new Date(report.scanTime).toLocaleString()} •{" "}
                <span className="scan-pill"><CircleDot size={12} /> {realReport ? "Scan completed" : "Example report"}</span>
              </p>
            </div>
            <button className="button button-ghost" type="button" onClick={() => downloadMarkdown(report)} disabled={!realReport}>
              <Download size={18} />
              Save Markdown
            </button>
          </div>

          <div className="status-card">
            <div>
              <span>Overall Status</span>
              <strong className={report.readinessScore >= 70 ? "score-good" : "score-warn"}>{statusForScore(report.readinessScore)}</strong>
              <p>
                {warningCount + reviewCount} review item{warningCount + reviewCount === 1 ? "" : "s"} found across{" "}
                {new Set(report.findings.map((finding) => finding.category)).size} categories.
              </p>
              {realReport ? (
                <p className="post-scan-privacy">
                  <Lock size={15} /> Scanned locally. No source code was uploaded.
                </p>
              ) : null}
            </div>
            <div className="score-ring" style={{ "--score": report.readinessScore } as CSSProperties}>
              <span>{report.readinessScore}</span>
              <small>/100</small>
            </div>
            <ul className="score-legend">
              <li><span className="dot warning" /> Warnings <strong>{warningCount}</strong></li>
              <li><span className="dot review" /> Reviews <strong>{reviewCount}</strong></li>
              <li><span className="dot pass" /> Pass <strong>{passCount}</strong></li>
            </ul>
          </div>

          <PriorityActions findings={report.findings} />

          <FindingFilters
            categoryFilter={categoryFilter}
            filteredCount={filteredFindings.length}
            report={report}
            severityFilter={severityFilter}
            setCategoryFilter={(nextCategory) => {
              setCategoryFilter(nextCategory);
              if (nextCategory !== "All categories") {
                setOpenCategory(nextCategory);
              }
            }}
            setSeverityFilter={setSeverityFilter}
          />

          <div className="report-accordion">
            {visibleCategories.length ? visibleCategories.map((category) => {
              const categoryFindings = filteredFindings.filter((finding) => finding.category === category);
              const categoryWarnings = categoryFindings.filter((finding) => finding.severity === "warning").length;
              const categoryReviews = categoryFindings.filter((finding) => finding.severity === "review").length;
              const open = openCategory === category;

              return (
                <article className="category-card" key={category}>
                  <button className="category-button" type="button" onClick={() => setOpenCategory(category)}>
                    <span className="category-icon"><IconForCategory category={category} /></span>
                    <span>
                      <strong>{category}</strong>
                      <small>{categorySummary(category, report)}</small>
                    </span>
                    <span className="category-chips">
                      {categoryWarnings ? <em className="chip chip-warning">{categoryWarnings} Warning</em> : null}
                      {categoryReviews ? <em className="chip chip-review">{categoryReviews} Review</em> : null}
                      {!categoryWarnings && !categoryReviews ? <em className="chip chip-pass">Looks good</em> : null}
                    </span>
                    <ChevronDown className={open ? "chevron-open" : ""} size={22} />
                  </button>
                  {open ? (
                    <div className="finding-stack">
                      {categoryFindings.map((finding) => (
                        <FindingRow finding={finding} key={finding.id} />
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            }) : (
              <div className="empty-filter-state">
                <Search size={22} />
                <strong>No findings match these filters</strong>
                <p>Try switching back to All or choosing another category.</p>
              </div>
            )}
          </div>

          <div className="bottom-grid">
            <section className="card files-card">
              <div className="section-head">
                <h3>Files to Review</h3>
                <button className="button button-ghost compact" type="button">Open in Explorer</button>
              </div>
              {report.filesToReview.length ? (
                report.filesToReview.slice(0, 6).map((file) => (
                  <div className="file-row" key={file.path}>
                    <FileText size={16} />
                    <code>{file.path}</code>
                    <span className={`chip chip-${file.highestSeverity}`}>{severityLabel(file.highestSeverity)}</span>
                    <ChevronRight size={16} />
                  </div>
                ))
              ) : (
                <p className="empty-copy">No review files surfaced in this scan.</p>
              )}
            </section>

            <section className="card copy-card">
              <div className="section-head">
                <h3>Copy into {assistantTarget}</h3>
                <button className="button button-ghost compact" type="button" onClick={copyAssistantSummary} disabled={!realReport}>
                  <Clipboard size={16} />
                  Copy
                </button>
              </div>
              <div className="segment-control" aria-label="Assistant target">
                {["Cursor", "Codex", "Claude Code", "Generic"].map((target) => (
                  <button
                    className={assistantTarget === target ? "selected" : ""}
                    key={target}
                    type="button"
                    onClick={() => setAssistantTarget(target)}
                  >
                    {target}
                  </button>
                ))}
              </div>
              <pre>{buildAssistantSummary(report, assistantTarget).slice(0, 820)}</pre>
              <p>This summary is tailored for AI coding tools. It keeps the scope focused on the findings above.</p>
            </section>
          </div>
        </section>
      </main>
    </div>
  );
}

function PriorityActions({ findings }: { findings: Finding[] }) {
  const priorityFindings = findings
    .filter((finding) => finding.severity !== "pass")
    .sort((a, b) => severityPriority[b.severity] - severityPriority[a.severity])
    .slice(0, 3);

  async function copyPrompt(finding: Finding) {
    await navigator.clipboard.writeText(buildFindingPrompt(finding));
  }

  return (
    <section className="priority-card">
      <div className="section-head">
        <div>
          <h3>Priority Actions</h3>
          <p>Start with these findings before you deploy or ask an AI coding tool to edit the project.</p>
        </div>
        <span className="scan-pill">{priorityFindings.length ? `${priorityFindings.length} to review` : "No action needed"}</span>
      </div>

      {priorityFindings.length ? (
        <div className="priority-list">
          {priorityFindings.map((finding, index) => (
            <article className="priority-item" key={finding.id}>
              <span className={`priority-number priority-${finding.severity}`}>{index + 1}</span>
              <div>
                <div className="priority-title-row">
                  <strong>{finding.title}</strong>
                  <em className={`chip chip-${finding.severity}`}>{severityLabel(finding.severity)}</em>
                </div>
                <p>{finding.suggestedAction}</p>
                <div className="priority-meta">
                  {finding.filePaths[0] ? <code>{finding.filePaths[0]}</code> : <span>Project-wide</span>}
                  {formatLineReferences(finding) ? <span>{formatLineReferences(finding)}</span> : null}
                </div>
              </div>
              <button className="button button-ghost compact" type="button" onClick={() => void copyPrompt(finding)}>
                <Clipboard size={15} />
                Copy fix prompt
              </button>
            </article>
          ))}
        </div>
      ) : (
        <p className="empty-copy">Barry did not find warning or review items in this scan.</p>
      )}
    </section>
  );
}

function FindingFilters({
  categoryFilter,
  filteredCount,
  report,
  severityFilter,
  setCategoryFilter,
  setSeverityFilter,
}: {
  categoryFilter: CategoryFilter;
  filteredCount: number;
  report: ScanReport;
  severityFilter: SeverityFilter;
  setCategoryFilter: (filter: CategoryFilter) => void;
  setSeverityFilter: (filter: SeverityFilter) => void;
}) {
  const severityOptions: Array<{ label: string; value: SeverityFilter; count: number }> = [
    { label: "All", value: "all", count: report.findings.length },
    { label: "Warnings", value: "warning", count: countBySeverity(report, "warning") },
    { label: "Review", value: "review", count: countBySeverity(report, "review") },
    { label: "Pass", value: "pass", count: countBySeverity(report, "pass") },
  ];

  return (
    <section className="finding-filters" aria-label="Filter findings">
      <div>
        <h3>Findings</h3>
        <p>{filteredCount} finding{filteredCount === 1 ? "" : "s"} shown</p>
      </div>
      <div className="filter-controls">
        <div className="filter-chip-group" aria-label="Filter by severity">
          {severityOptions.map((option) => (
            <button
              className={severityFilter === option.value ? "filter-chip selected" : "filter-chip"}
              key={option.value}
              type="button"
              onClick={() => setSeverityFilter(option.value)}
            >
              {option.label}
              <span>{option.count}</span>
            </button>
          ))}
        </div>
        <label className="category-filter">
          <span>Category</span>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as CategoryFilter)}>
            <option>All categories</option>
            {categories.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

function WorkflowStep({
  number,
  icon,
  title,
  children,
}: {
  number: string;
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="workflow-step">
      <span className="rail-number">{number}</span>
      <span className="rail-icon">{icon}</span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

function categorySummary(category: FindingCategory, report: ScanReport) {
  if (category === "Project type detection") {
    return `Detected ${report.detectedStack.framework} and key configuration.`;
  }
  if (category === "Environment variables") {
    return "Missing, unused, and risky environment variables.";
  }
  if (category === "Deployment risks") {
    return "Issues that could impact production deployment.";
  }
  if (category === "Route mismatches") {
    return "Potential issues between requests, routes, and files.";
  }
  return "TODOs, logs, placeholders, and file-level cleanup.";
}

function FindingRow({ finding }: { finding: Finding }) {
  const [open, setOpen] = useState(false);
  const Icon = finding.severity === "pass" ? CheckCircle2 : finding.severity === "warning" ? AlertTriangle : CircleDot;

  async function copyFindingPrompt() {
    await navigator.clipboard.writeText(buildFindingPrompt(finding));
  }

  return (
    <article className="finding-row">
      <button type="button" onClick={() => setOpen(!open)}>
        <Icon className={`severity-${finding.severity}`} size={19} />
        <span>
          <strong>{finding.title}</strong>
          <small>{finding.filePaths[0] ?? "Project-wide"}</small>
        </span>
        <em className={`chip chip-${finding.severity}`}>{severityLabel(finding.severity)}</em>
        <ChevronDown className={open ? "chevron-open" : ""} size={18} />
      </button>
      {open ? (
        <div className="finding-detail">
          <p><strong>What Barry detected:</strong> {finding.plainEnglishSummary}</p>
          <p><strong>Why this matters:</strong> {finding.whyItMatters}</p>
          <p><strong>Suggested action:</strong> {finding.suggestedAction}</p>
          {finding.safeDetails?.length ? <p><strong>Safe details:</strong> {finding.safeDetails.join("; ")}</p> : null}
          {finding.lineReferences?.length ? <p><strong>Lines:</strong> {formatLineReferences(finding)}</p> : null}
          {finding.filePaths.length ? <p><strong>Files:</strong> {finding.filePaths.join(", ")}</p> : null}
          <button className="button button-ghost compact" type="button" onClick={copyFindingPrompt}>
            <Clipboard size={15} />
            Copy this fix prompt
          </button>
        </div>
      ) : null}
    </article>
  );
}

function ProjectMapPage({ setView }: { setView: (view: View) => void }) {
  const [project, setProject] = useState<ProjectInput | null>(null);
  const [mapReport, setMapReport] = useState<ProjectMapReport | null>(null);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState("");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  async function loadProject(nextProject: ProjectInput) {
    setProject(nextProject);
    setStatus("checking");
    setMapReport(buildProjectMap(nextProject));
    setStatus("complete");
  }

  async function handleZipFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readZipProject(file));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not create a Project Map from that ZIP.");
    }
  }

  async function handleFolder(files?: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readFolderProject(files));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not create a Project Map from that folder.");
    }
  }

  function handleDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    void handleZipFile(event.dataTransfer.files[0]);
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
          <BrandLogo compact />
        </button>
        <span className="sidebar-label">Tools</span>
        <nav className="tool-list">
          {toolItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.view === "project-map" ? "tool-active" : ""}
                key={item.label}
                type="button"
                onClick={() => item.ready && setView(item.view ?? "dashboard")}
              >
                <Icon size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                {!item.ready ? <em>Soon</em> : null}
              </button>
            );
          })}
        </nav>
        <SidebarFishMark />
        <div className="recent-projects">
          <span className="sidebar-label">Project Map</span>
          <p className="recent-empty">Maps are generated locally from the chosen project. Source code is not stored.</p>
        </div>
        <button className="sidebar-settings" type="button" onClick={() => setView("settings")}>
          <Settings size={18} />
          Settings
        </button>
      </aside>

      <main className="dashboard-main">
        <div className="dashboard-card project-map-card">
          <div className="dashboard-head">
            <div>
              <h1>Project Map</h1>
              <p>Understand the shape of your app before you ask AI to change it.</p>
            </div>
            <div>
              <button className="button button-ghost" type="button" onClick={() => folderInputRef.current?.click()}>
                <FolderOpen size={17} />
                Choose Folder
              </button>
              <button className="button button-dark" type="button" onClick={() => zipInputRef.current?.click()}>
                <Upload size={17} />
                Choose your project ZIP
              </button>
            </div>
          </div>

          <input
            ref={zipInputRef}
            className="hidden-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => void handleZipFile(event.target.files?.[0])}
          />
          <input
            ref={folderInputRef}
            className="hidden-input"
            type="file"
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(event) => void handleFolder(event.target.files)}
          />

          {!mapReport ? (
            <section className="project-map-empty">
              <button className="upload-panel" type="button" onClick={() => zipInputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                <Map size={38} />
                <strong>Create a local Project Map</strong>
                <span>Choose a project ZIP or folder to map pages, routes, services, env names and key files.</span>
                <em>{status === "reading" || status === "checking" ? "Mapping..." : "Choose ZIP"}</em>
              </button>
              <div className="privacy-card">
                <span className="privacy-icon"><Lock size={26} /></span>
                <div>
                  <strong>Local-first map</strong>
                  <p>Barry reads the project in your browser and exports only safe structure, file paths and variable names.</p>
                  {status === "error" ? <span className="error-line">{error}</span> : null}
                </div>
              </div>
            </section>
          ) : (
            <>
              <section className="project-map-overview">
                <div className="project-details">
                  <h2><Map size={19} /> {mapReport.projectName}</h2>
                  <p>
                    {mapReport.fileCount} files mapped • {mapReport.detectedStack.framework} • {mapReport.detectedStack.language}
                  </p>
                  <div className="details-grid">
                    <span>Runtime<strong>{mapReport.detectedStack.runtime}</strong></span>
                    <span>Confidence<strong>{mapReport.detectedStack.confidence}</strong></span>
                    <span>Pages<strong>{mapReport.frontEndPages.length}</strong></span>
                    <span>Routes<strong>{mapReport.backendRoutes.length}</strong></span>
                  </div>
                </div>
                <div className="map-summary-card">
                  <span className="scan-pill"><CircleDot size={12} /> Project Map complete</span>
                  <p>{mapReport.architectureSummary}</p>
                  <button className="button button-dark" type="button" onClick={() => downloadProjectMapMarkdown(mapReport)}>
                    <Download size={17} />
                    Download Markdown
                  </button>
                </div>
              </section>

              <section className="map-grid">
                <ProjectMapRoutePanel title="Front-end pages" routes={mapReport.frontEndPages} empty="No page files detected." />
                <ProjectMapRoutePanel title="Back-end and API routes" routes={mapReport.backendRoutes} empty="No server routes detected." />
                <ProjectMapListPanel title="API route files" items={mapReport.apiRouteFiles} empty="No framework API route files detected." />
                <ProjectMapListPanel title="External services" items={mapReport.externalServices} empty="No common external services detected." />
                <ProjectMapListPanel title="Environment names" items={mapReport.environmentVariables} empty="No environment variable names detected." />
                <ProjectMapKeyFilePanel title="Likely entry points" files={mapReport.entryPoints} empty="No common entry points detected." />
                <ProjectMapKeyFilePanel title="Key configuration files" files={mapReport.importantConfigFiles} empty="No key configuration files detected." />
                <section className="card map-tree-card">
                  <h3>Folder tree</h3>
                  <pre>{mapReport.folderTree}</pre>
                </section>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function ProjectMapRoutePanel({
  empty,
  routes,
  title,
}: {
  empty: string;
  routes: ProjectMapRoute[];
  title: string;
}) {
  return (
    <section className="card map-panel">
      <h3>{title}</h3>
      {routes.length ? (
        routes.map((route) => (
          <div className="map-row" key={`${route.method}-${route.path}-${route.filePath}`}>
            <span className="chip chip-review">{route.method}</span>
            <div>
              <strong>{route.path}</strong>
              <small>{route.filePath}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">{empty}</p>
      )}
    </section>
  );
}

function ProjectMapListPanel({ empty, items, title }: { empty: string; items: string[]; title: string }) {
  return (
    <section className="card map-panel">
      <h3>{title}</h3>
      {items.length ? (
        <div className="map-chip-list">
          {items.map((item) => (
            <span className="chip chip-pass" key={item}>{item}</span>
          ))}
        </div>
      ) : (
        <p className="empty-copy">{empty}</p>
      )}
    </section>
  );
}

function ProjectMapKeyFilePanel({
  empty,
  files,
  title,
}: {
  empty: string;
  files: ProjectMapKeyFile[];
  title: string;
}) {
  return (
    <section className="card map-panel">
      <h3>{title}</h3>
      {files.length ? (
        files.map((file) => (
          <div className="map-row" key={`${file.path}-${file.reason}`}>
            <FileText size={18} />
            <div>
              <strong>{file.path}</strong>
              <small>{file.reason}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">{empty}</p>
      )}
    </section>
  );
}

function EnvDoctorPage({ setView }: { setView: (view: View) => void }) {
  const [project, setProject] = useState<ProjectInput | null>(null);
  const [report, setReport] = useState<EnvDoctorReport | null>(null);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState("");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  async function loadProject(nextProject: ProjectInput) {
    setProject(nextProject);
    setStatus("checking");
    setReport(buildEnvDoctorReport(nextProject));
    setStatus("complete");
  }

  async function handleZipFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readZipProject(file));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Env Doctor on that ZIP.");
    }
  }

  async function handleFolder(files?: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readFolderProject(files));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Env Doctor on that folder.");
    }
  }

  function handleDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    void handleZipFile(event.dataTransfer.files[0]);
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
          <BrandLogo compact />
        </button>
        <span className="sidebar-label">Tools</span>
        <nav className="tool-list">
          {toolItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.view === "env-doctor" ? "tool-active" : ""}
                key={item.label}
                type="button"
                onClick={() => item.ready && setView(item.view ?? "dashboard")}
              >
                <Icon size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                {!item.ready ? <em>Soon</em> : null}
              </button>
            );
          })}
        </nav>
        <SidebarFishMark />
        <div className="recent-projects">
          <span className="sidebar-label">Env Doctor</span>
          <p className="recent-empty">Barry reports variable names only. Secret values are never shown in the Env Doctor report.</p>
        </div>
        <button className="sidebar-settings" type="button" onClick={() => setView("settings")}>
          <Settings size={18} />
          Settings
        </button>
      </aside>

      <main className="dashboard-main">
        <div className="dashboard-card env-doctor-card">
          <div className="dashboard-head">
            <div>
              <h1>Env Doctor</h1>
              <p>Find missing, unused, duplicated and risky environment variable names before deployment.</p>
            </div>
            <div>
              <button className="button button-ghost" type="button" onClick={() => folderInputRef.current?.click()}>
                <FolderOpen size={17} />
                Choose Folder
              </button>
              <button className="button button-dark" type="button" onClick={() => zipInputRef.current?.click()}>
                <Upload size={17} />
                Choose your project ZIP
              </button>
            </div>
          </div>

          <input
            ref={zipInputRef}
            className="hidden-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => void handleZipFile(event.target.files?.[0])}
          />
          <input
            ref={folderInputRef}
            className="hidden-input"
            type="file"
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(event) => void handleFolder(event.target.files)}
          />

          {!report ? (
            <section className="project-map-empty">
              <button className="upload-panel" type="button" onClick={() => zipInputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                <KeyRound size={38} />
                <strong>Run Env Doctor locally</strong>
                <span>Choose a project ZIP or folder to check env names, provider requirements and hard-coded development URLs.</span>
                <em>{status === "reading" || status === "checking" ? "Checking..." : "Choose ZIP"}</em>
              </button>
              <div className="privacy-card">
                <span className="privacy-icon"><Lock size={26} /></span>
                <div>
                  <strong>No secret values shown</strong>
                  <p>Barry only reports variable names, files and safe summaries. Raw env values are not exported.</p>
                  {status === "error" ? <span className="error-line">{error}</span> : null}
                </div>
              </div>
            </section>
          ) : (
            <>
              <section className="env-overview">
                <div className="map-summary-card">
                  <span className="scan-pill"><CircleDot size={12} /> Env Doctor complete</span>
                  <h2>{project?.name ?? report.projectName}</h2>
                  <p>{report.summary}</p>
                  <button className="button button-dark" type="button" onClick={() => downloadEnvDoctorMarkdown(report)}>
                    <Download size={17} />
                    Download Markdown
                  </button>
                </div>
                <EnvSummaryCard label="Missing" count={report.counts.missing} severity="missing" />
                <EnvSummaryCard label="Warnings" count={report.counts.warning} severity="warning" />
                <EnvSummaryCard label="Review" count={report.counts.review} severity="review" />
              </section>

              <section className="map-grid env-grid">
                <EnvFindingsPanel findings={report.findings} />
                <EnvProviderPanel providers={report.providers} />
                <EnvUrlPanel urls={report.hardcodedUrls} />
                <EnvVariableTable variables={report.variables} />
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function EnvSummaryCard({ count, label, severity }: { count: number; label: string; severity: EnvSeverity }) {
  const Icon = severity === "warning" || severity === "missing" ? AlertTriangle : severity === "review" ? CircleDot : CheckCircle2;
  return (
    <article className={`summary-card env-summary env-${severity}`}>
      <Icon size={25} />
      <span>{label}</span>
      <strong>{count}</strong>
      <small>{severity === "missing" ? "Add docs" : severity === "warning" ? "Fix before deploy" : "Check names"}</small>
    </article>
  );
}

function EnvFindingsPanel({ findings }: { findings: EnvFinding[] }) {
  return (
    <section className="card map-panel">
      <h3>Findings</h3>
      {findings.length ? (
        findings.map((finding) => (
          <div className="env-finding" key={`${finding.title}-${finding.severity}`}>
            <span className={`chip chip-${finding.severity === "warning" || finding.severity === "missing" ? "warning" : "review"}`}>
              {finding.severity}
            </span>
            <strong>{finding.title}</strong>
            <p>{finding.summary}</p>
            <small>{finding.action}</small>
          </div>
        ))
      ) : (
        <p className="empty-copy">No environment findings detected.</p>
      )}
    </section>
  );
}

function EnvProviderPanel({ providers }: { providers: ProviderChecklistItem[] }) {
  return (
    <section className="card map-panel">
      <h3>Provider checklist</h3>
      {providers.length ? (
        providers.map((provider) => (
          <div className="map-row" key={provider.provider}>
            <span className={`chip chip-${provider.status === "ok" ? "pass" : "review"}`}>{provider.status}</span>
            <div>
              <strong>{provider.provider}</strong>
              <small>{provider.note}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">No common providers detected.</p>
      )}
    </section>
  );
}

function EnvUrlPanel({ urls }: { urls: EnvDoctorReport["hardcodedUrls"] }) {
  return (
    <section className="card map-panel">
      <h3>Development URLs</h3>
      {urls.length ? (
        urls.map((url) => (
          <div className="map-row" key={`${url.filePath}-${url.line}-${url.kind}`}>
            <Globe2 size={18} />
            <div>
              <strong>{url.kind}</strong>
              <small>{url.filePath}:{url.line}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">No hard-coded local or development URLs detected.</p>
      )}
    </section>
  );
}

function EnvVariableTable({ variables }: { variables: EnvVariableRow[] }) {
  return (
    <section className="card env-table-card">
      <h3>Variable table</h3>
      {variables.length ? (
        <div className="env-table">
          <div className="env-table-head">
            <span>Name</span>
            <span>Status</span>
            <span>Source</span>
            <span>Note</span>
          </div>
          {variables.map((variable) => (
            <div className="env-table-row" key={variable.name}>
              <strong>{variable.name}</strong>
              <span className={`chip chip-${variable.status === "ok" ? "pass" : variable.status === "warning" || variable.status === "missing" ? "warning" : "review"}`}>
                {variable.status}
              </span>
              <span>{variable.source}</span>
              <small>{variable.note}</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty-copy">No environment variable names detected.</p>
      )}
    </section>
  );
}

function RouteCheckPage({ setView }: { setView: (view: View) => void }) {
  const [project, setProject] = useState<ProjectInput | null>(null);
  const [report, setReport] = useState<RouteCheckReport | null>(null);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "frontend" | "backend" | "mismatches">("all");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  async function loadProject(nextProject: ProjectInput) {
    setProject(nextProject);
    setStatus("checking");
    setReport(buildRouteCheckReport(nextProject));
    setStatus("complete");
  }

  async function handleZipFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readZipProject(file));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Route Check on that ZIP.");
    }
  }

  async function handleFolder(files?: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readFolderProject(files));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Route Check on that folder.");
    }
  }

  function handleDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    void handleZipFile(event.dataTransfer.files[0]);
  }

  const mismatchCount = report
    ? report.counts["method-mismatch"] + report.counts["possible-mismatch"] + report.counts["frontend-only"]
    : 0;

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
          <BrandLogo compact />
        </button>
        <span className="sidebar-label">Tools</span>
        <nav className="tool-list">
          {toolItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.view === "route-check" ? "tool-active" : ""}
                key={item.label}
                type="button"
                onClick={() => item.ready && setView(item.view ?? "dashboard")}
              >
                <Icon size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                {!item.ready ? <em>Soon</em> : null}
              </button>
            );
          })}
        </nav>
        <SidebarFishMark />
        <div className="recent-projects">
          <span className="sidebar-label">Route Check</span>
          <p className="recent-empty">Compares frontend calls with backend routes. No source code is stored.</p>
        </div>
        <button className="sidebar-settings" type="button" onClick={() => setView("settings")}>
          <Settings size={18} />
          Settings
        </button>
      </aside>

      <main className="dashboard-main">
        <div className="dashboard-card route-check-card">
          <div className="dashboard-head">
            <div>
              <h1>Route Check</h1>
              <p>Compare frontend API calls with backend routes before a tiny mismatch breaks the app.</p>
            </div>
            <div>
              <button className="button button-ghost" type="button" onClick={() => folderInputRef.current?.click()}>
                <FolderOpen size={17} />
                Choose Folder
              </button>
              <button className="button button-dark" type="button" onClick={() => zipInputRef.current?.click()}>
                <Upload size={17} />
                Choose your project ZIP
              </button>
            </div>
          </div>

          <input
            ref={zipInputRef}
            className="hidden-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => void handleZipFile(event.target.files?.[0])}
          />
          <input
            ref={folderInputRef}
            className="hidden-input"
            type="file"
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(event) => void handleFolder(event.target.files)}
          />

          {!report ? (
            <section className="project-map-empty">
              <button className="upload-panel" type="button" onClick={() => zipInputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                <Search size={38} />
                <strong>Run Route Check locally</strong>
                <span>Choose a project ZIP or folder to compare fetch/Axios calls with Express and Next.js routes.</span>
                <em>{status === "reading" || status === "checking" ? "Checking..." : "Choose ZIP"}</em>
              </button>
              <div className="privacy-card">
                <span className="privacy-icon"><Lock size={26} /></span>
                <div>
                  <strong>Local route comparison</strong>
                  <p>Barry reads route-like files in your browser and exports safe paths, methods and file references.</p>
                  {status === "error" ? <span className="error-line">{error}</span> : null}
                </div>
              </div>
            </section>
          ) : (
            <>
              <section className="env-overview">
                <div className="map-summary-card">
                  <span className="scan-pill"><CircleDot size={12} /> Route Check complete</span>
                  <h2>{project?.name ?? report.projectName}</h2>
                  <p>{report.summary}</p>
                  <button className="button button-dark" type="button" onClick={() => downloadRouteCheckMarkdown(report)}>
                    <Download size={17} />
                    Download Markdown
                  </button>
                </div>
                <RouteSummaryCard label="Mismatches" count={mismatchCount} status="possible-mismatch" />
                <RouteSummaryCard label="Matches" count={report.counts.match} status="match" />
                <RouteSummaryCard label="Review" count={report.counts.review + report.counts["backend-only"]} status="review" />
              </section>

              <section className="route-filter">
                {[
                  ["all", "All"],
                  ["mismatches", "Possible mismatches"],
                  ["frontend", "Front end"],
                  ["backend", "Back end"],
                ].map(([value, label]) => (
                  <button
                    className={filter === value ? "filter-chip selected" : "filter-chip"}
                    key={value}
                    type="button"
                    onClick={() => setFilter(value as typeof filter)}
                  >
                    {label}
                  </button>
                ))}
              </section>

              <section className="map-grid route-grid">
                {(filter === "all" || filter === "mismatches") ? <RouteFindingsPanel findings={report.findings} /> : null}
                {(filter === "all" || filter === "frontend") ? <RouteEndpointPanel title="Front-end calls" endpoints={report.frontendCalls} /> : null}
                {(filter === "all" || filter === "backend") ? <RouteEndpointPanel title="Back-end routes" endpoints={report.backendRoutes} /> : null}
                {filter === "all" ? <RouteBaseUrlPanel warnings={report.baseUrlWarnings} /> : null}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function RouteSummaryCard({ count, label, status }: { count: number; label: string; status: RouteStatus }) {
  const risky = status === "possible-mismatch" || status === "method-mismatch" || status === "frontend-only";
  const Icon = risky ? AlertTriangle : status === "match" ? CheckCircle2 : CircleDot;
  return (
    <article className={`summary-card env-summary ${risky ? "env-warning" : status === "match" ? "env-ok" : "env-review"}`}>
      <Icon size={25} />
      <span>{label}</span>
      <strong>{count}</strong>
      <small>{risky ? "Fix first" : status === "match" ? "Looks aligned" : "Check usage"}</small>
    </article>
  );
}

function RouteFindingsPanel({ findings }: { findings: RouteFinding[] }) {
  const visible = findings.filter((finding) => finding.status !== "match");
  return (
    <section className="card route-findings-card">
      <h3>Possible route issues</h3>
      {visible.length ? (
        visible.map((finding) => (
          <div className="env-finding" key={`${finding.title}-${finding.summary}`}>
            <span className={`chip chip-${finding.status === "backend-only" || finding.status === "review" ? "review" : "warning"}`}>
              {finding.status}
            </span>
            <strong>{finding.title}</strong>
            <p>{finding.summary}</p>
            <small>{finding.action}</small>
          </div>
        ))
      ) : (
        <p className="empty-copy">No route mismatches detected.</p>
      )}
    </section>
  );
}

function routeEndpointKey(endpoint: FrontendCall | BackendRoute) {
  return `${endpoint.method}-${endpoint.path}-${endpoint.filePath}-${endpoint.line}`;
}

function RouteEndpointPanel({ endpoints, title }: { endpoints: Array<FrontendCall | BackendRoute>; title: string }) {
  return (
    <section className="card map-panel">
      <h3>{title}</h3>
      {endpoints.length ? (
        endpoints.map((endpoint) => (
          <div className="map-row" key={routeEndpointKey(endpoint)}>
            <span className="chip chip-review">{endpoint.method}</span>
            <div>
              <strong>{endpoint.path}</strong>
              <small>{endpoint.filePath}:{endpoint.line} via {endpoint.source}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">None detected.</p>
      )}
    </section>
  );
}

function RouteBaseUrlPanel({ warnings }: { warnings: RouteCheckReport["baseUrlWarnings"] }) {
  return (
    <section className="card map-panel">
      <h3>Base URLs and ports</h3>
      {warnings.length ? (
        warnings.map((warning) => (
          <div className="map-row" key={`${warning.filePath}-${warning.line}-${warning.baseUrl}`}>
            <Globe2 size={18} />
            <div>
              <strong>{warning.port ? `Port ${warning.port}` : "Hard-coded URL"}</strong>
              <small>{warning.filePath}:{warning.line}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">No hard-coded localhost base URLs or ports detected in frontend calls.</p>
      )}
    </section>
  );
}

function ChangeListPanel({ empty, items, title }: { empty: string; items: string[]; title: string }) {
  return (
    <section className="card map-panel">
      <h3>{title}</h3>
      {items.length ? (
        <ul className="change-list">
          {items.map((item) => (
            <li key={`${title}-${item}`}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="empty-copy">{empty}</p>
      )}
    </section>
  );
}

function BugBundlePage({ setView }: { setView: (view: View) => void }) {
  const [project, setProject] = useState<ProjectInput | null>(null);
  const [report, setReport] = useState<BugBundleReport | null>(null);
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [error, setError] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [reproductionSteps, setReproductionSteps] = useState("");
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  async function loadProject(nextProject: ProjectInput) {
    setProject(nextProject);
    setStatus("complete");
    setReport(null);
  }

  async function handleZipFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readZipProject(file));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Bug Bundle on that ZIP.");
    }
  }

  async function handleFolder(files?: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      setError("");
      setStatus("reading");
      await loadProject(await readFolderProject(files));
    } catch (cause) {
      setStatus("error");
      setError(cause instanceof Error ? cause.message : "Barry could not run Bug Bundle on that folder.");
    }
  }

  function handleDrop(event: React.DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    void handleZipFile(event.dataTransfer.files[0]);
  }

  function runBundle() {
    if (!errorMessage.trim()) {
      return;
    }
    setStatus("checking");
    setReport(buildBugBundleReport({ errorMessage, reproductionSteps, project }));
    setStatus("complete");
  }

  async function copyInstruction() {
    if (!report) return;
    await navigator.clipboard.writeText(report.assistantInstruction);
  }

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
          <BrandLogo compact />
        </button>
        <span className="sidebar-label">Tools</span>
        <nav className="tool-list">
          {toolItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.view === "bug-bundle" ? "tool-active" : ""}
                key={item.label}
                type="button"
                onClick={() => item.ready && setView(item.view ?? "dashboard")}
              >
                <Icon size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                {!item.ready ? <em>Soon</em> : null}
              </button>
            );
          })}
        </nav>
        <SidebarFishMark />
        <div className="recent-projects">
          <span className="sidebar-label">Bug Bundle</span>
          <p className="recent-empty">Turn pasted errors into a structured debugging pack for your coding assistant.</p>
        </div>
        <button className="sidebar-settings" type="button" onClick={() => setView("settings")}>
          <Settings size={18} />
          Settings
        </button>
      </aside>

      <main className="dashboard-main">
        <div className="dashboard-card bug-bundle-card">
          <div className="dashboard-head">
            <div>
              <h1>Bug Bundle</h1>
              <p>Paste an error and Barry will package the useful context before you ask AI to debug it.</p>
            </div>
            <div>
              <button className="button button-ghost" type="button" onClick={() => folderInputRef.current?.click()}>
                <FolderOpen size={17} />
                Choose Folder
              </button>
              <button className="button button-dark" type="button" onClick={() => zipInputRef.current?.click()}>
                <Upload size={17} />
                Choose your project ZIP
              </button>
            </div>
          </div>

          <input
            ref={zipInputRef}
            className="hidden-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => void handleZipFile(event.target.files?.[0])}
          />
          <input
            ref={folderInputRef}
            className="hidden-input"
            type="file"
            multiple
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(event) => void handleFolder(event.target.files)}
          />

          <section className="change-guard-inputs bug-bundle-inputs">
            <button className="upload-panel" type="button" onClick={() => zipInputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
              <Wrench size={38} />
              <strong>{project ? project.name : "Project context is optional"}</strong>
              <span>{project ? `${project.files.length} files ready for Bug Bundle` : "Paste an error now, or add a ZIP/folder for file matching."}</span>
              <em>{status === "reading" ? "Reading..." : "Choose ZIP"}</em>
            </button>
            <div className="change-form bug-form">
              <label>
                <span>Error message or terminal output</span>
                <textarea
                  value={errorMessage}
                  onChange={(event) => setErrorMessage(event.target.value)}
                  placeholder="Paste the full error, stack trace or terminal output here."
                />
              </label>
              <label>
                <span>Reproduction steps</span>
                <textarea
                  value={reproductionSteps}
                  onChange={(event) => setReproductionSteps(event.target.value)}
                  placeholder="Optional: what did you click, run or change before the error appeared?"
                />
              </label>
              <button className="button button-dark" type="button" onClick={runBundle} disabled={!errorMessage.trim()}>
                <Play size={17} />
                Create Bug Bundle
              </button>
              {status === "error" ? <span className="error-line">{error}</span> : null}
            </div>
          </section>

          {report ? (
            <>
              <section className="map-summary-card change-summary bug-summary">
                <span className="scan-pill"><CircleDot size={12} /> Bug Bundle complete</span>
                <h2>{report.errorSummary}</h2>
                <p>{report.summary}</p>
                <div className="bug-meta">
                  <span>Stack: {report.detectedStack}</span>
                  <span>Project: {report.projectName}</span>
                </div>
                <div className="rail-actions">
                  <button className="button button-dark" type="button" onClick={copyInstruction}>
                    <Clipboard size={17} />
                    Copy debug brief
                  </button>
                  <button className="button button-ghost" type="button" onClick={() => downloadBugBundleMarkdown(report)}>
                    <Download size={17} />
                    Download Markdown
                  </button>
                </div>
              </section>

              <section className="map-grid change-grid bug-grid">
                <BugFilePanel files={report.relevantFiles} />
                <BugCausePanel causes={report.likelyCauses} />
                <BugScriptPanel scripts={report.relevantScripts} />
                <ChangeListPanel title="Environment variable names" items={report.environmentVariables} empty="No environment variable names detected." />
                <ChangeListPanel title="Suggested debugging order" items={report.debuggingOrder} empty="No debugging steps suggested." />
                <section className="card change-prompt-card">
                  <h3>Coding assistant prompt</h3>
                  <pre>{report.assistantInstruction}</pre>
                </section>
              </section>
            </>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function BugFilePanel({ files }: { files: BugBundleFile[] }) {
  return (
    <section className="card map-panel">
      <h3>Likely relevant files</h3>
      {files.length ? (
        files.map((file) => (
          <div className="map-row" key={`bug-file-${file.path}-${file.line ?? 0}`}>
            <span className="chip chip-review">{file.confidence}</span>
            <div>
              <strong>{file.path}{file.line ? `:${file.line}` : ""}</strong>
              <small>{file.reason}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">Choose a project ZIP or folder to let Barry match the error to likely files.</p>
      )}
    </section>
  );
}

function BugCausePanel({ causes }: { causes: BugCause[] }) {
  return (
    <section className="card map-panel">
      <h3>Likely causes</h3>
      {causes.map((cause) => (
        <div className="env-finding" key={cause.title}>
          <span className={`chip chip-${cause.likelihood === "High" ? "warning" : "review"}`}>{cause.likelihood}</span>
          <strong>{cause.title}</strong>
          <p>{cause.why}</p>
          <small>{cause.firstCheck}</small>
        </div>
      ))}
    </section>
  );
}

function BugScriptPanel({ scripts }: { scripts: BugBundleReport["relevantScripts"] }) {
  return (
    <section className="card map-panel">
      <h3>Relevant scripts</h3>
      {scripts.length ? (
        scripts.map((script) => (
          <div className="map-row" key={`bug-script-${script.name}`}>
            <Code2 size={18} />
            <div>
              <strong>npm run {script.name}</strong>
              <small>{script.command} · {script.reason}</small>
            </div>
          </div>
        ))
      ) : (
        <p className="empty-copy">No package scripts detected. Choose a project with package.json for stronger checks.</p>
      )}
    </section>
  );
}

function DashboardPage({ setView }: { setView: (view: View) => void }) {
  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <button className="logo-button" type="button" onClick={() => setView("landing")} aria-label="Go to home page">
          <BrandLogo compact />
        </button>
        <span className="sidebar-label">Tools</span>
        <nav className="tool-list">
          {toolItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={item.view === "scan" ? "tool-active" : ""}
                key={item.label}
                type="button"
                onClick={() => item.ready && setView(item.view ?? "dashboard")}
              >
                <Icon size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                {!item.ready ? <em>Soon</em> : null}
              </button>
            );
          })}
        </nav>
        <SidebarFishMark />
        <div className="recent-projects">
          <span className="sidebar-label">Free Version</span>
          <p className="recent-empty">No accounts, no saved projects and no subscriptions. Run a tool, export what you need, then keep building.</p>
        </div>
        <button className="sidebar-settings" type="button" onClick={() => setView("settings")}>
          <Settings size={18} />
          Settings
        </button>
      </aside>
      <main className="dashboard-main">
        <div className="dashboard-card">
          <div className="dashboard-head">
            <div>
              <h1>Barry Coder Tools</h1>
              <p>Free local-first checks for AI-assisted builders. Nothing here requires an account or saves your project.</p>
            </div>
            <div>
              <button className="button button-dark" type="button" onClick={() => setView("scan")}>
                <Plus size={17} />
                New Scan
              </button>
            </div>
          </div>
          <div className="dashboard-overview">
            <button className="upload-panel" type="button" onClick={() => setView("scan")}>
              <Upload size={36} />
              <strong>Choose your project</strong>
              <span>Drag and drop a folder or zip. Max 200MB.</span>
              <em>Choose Folder</em>
            </button>
            <div className="project-details">
              <h2><FolderOpen size={19} /> Session-only by design</h2>
              <p>
                Barry reads your chosen files in the browser for the active tool. Export reports when you want to keep the result.
              </p>
              <div className="details-grid">
                <span>Accounts<strong>None</strong></span>
                <span>Saved projects<strong>None</strong></span>
                <span>AI calls<strong>None</strong></span>
                <span>Exports<strong>Manual</strong></span>
              </div>
            </div>
            <div className="readiness-card">
              <span>Free Local Toolkit</span>
              <div className="score-ring" style={{ "--score": 100 } as CSSProperties}>
                <span>£0</span>
              </div>
              <strong>No subscription</strong>
              <p>All current tools are static browser-side helpers. They do not call OpenAI, Anthropic or Google.</p>
            </div>
          </div>
          <div className="summary-cards">
            <SummaryCard severity="pass" count={5} label="Free local tools." />
            <SummaryCard severity="review" count={0} label="Saved projects." />
            <SummaryCard severity="warning" count={0} label="AI API calls." />
          </div>
          <div className="dashboard-lower">
            <section className="card">
              <h3>Use Barry When</h3>
              <div className="history-row">
                <div>
                  <strong>You need a clearer prompt</strong>
                  <small>Run Preflight or Bug Bundle before handing work to an AI coding tool.</small>
                </div>
              </div>
              <div className="history-row">
                <div>
                  <strong>You are unsure what is broken</strong>
                  <small>Use Project Map, Env Doctor and Route Check to turn vague problems into specific checks.</small>
                </div>
              </div>
              <div className="history-row">
                <div>
                  <strong>You want the shape of the app</strong>
                  <small>Use Project Map to understand folders, routes, entry points and important files before editing.</small>
                </div>
              </div>
            </section>
            <section className="card">
              <h3>Local Privacy Boundary</h3>
              <pre>{`Stored locally:
- Theme preference only

Not stored:
- Source code
- ZIP contents
- Environment values
- Full reports
- Project history
- Account data`}</pre>
              <button className="button button-dark full" type="button" onClick={() => setView("scan")}>
                Run Preflight
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

function SummaryCard({ severity, count, label }: { severity: FindingSeverity; count: number; label: string }) {
  const Icon = severity === "pass" ? CheckCircle2 : severity === "warning" ? AlertTriangle : CircleDot;
  return (
    <article className={`summary-card summary-${severity}`}>
      <Icon size={26} />
      <span>{severityLabel(severity)}</span>
      <strong>{count}</strong>
      <small>{label}</small>
      <ChevronRight size={18} />
    </article>
  );
}

function SettingsPage({
  selectedTheme,
  onThemeChange,
  setView,
}: {
  selectedTheme: PastelTheme;
  onThemeChange: (theme: PastelTheme) => void;
  setView: (view: View) => void;
}) {
  return (
    <div className="workspace">
      <ShellNav view="settings" setView={setView} />
      <main className="settings-page">
        <section className="settings-card">
          <div>
            <span className="eyebrow">Settings</span>
            <h1>Appearance</h1>
            <p>Choose the pastel colour used across your Barry Coder workspace.</p>
          </div>
          <ThemePicker selectedTheme={selectedTheme} onThemeChange={onThemeChange} />
          <div className="theme-preview">
            <div>
              <span className="scan-pill"><CircleDot size={12} /> Live preview</span>
              <h2>{selectedTheme.name}</h2>
              <p>Near-black typography, warm report cards and stable status colours stay consistent.</p>
            </div>
            <button className="button button-dark" type="button" onClick={() => onThemeChange(themes[0])}>
              <RotateCcw size={16} />
              Reset to Barry Yellow
            </button>
          </div>
          <p className="local-note">
            This preference is stored locally during the MVP. No account or remote profile is required.
          </p>
        </section>
      </main>
    </div>
  );
}

export function App() {
  const [view, setView] = useState<View>("landing");
  const [selectedTheme, setSelectedTheme] = useState<PastelTheme>(() => getSavedTheme());
  const [themePreferenceSaved, setThemePreferenceSaved] = useState(() => hasSavedThemePreference());
  const [pendingZipFile, setPendingZipFile] = useState<File | null>(null);

  useEffect(() => {
    applyTheme(selectedTheme);
    if (themePreferenceSaved) {
      localStorage.setItem(themeStorageKey, selectedTheme.name);
    }
  }, [selectedTheme, themePreferenceSaved]);

  function saveThemePreference(theme: PastelTheme) {
    setThemePreferenceSaved(true);
    localStorage.setItem(themePreferenceStorageKey, "true");
    setSelectedTheme(theme);
  }

  const renderedView = useMemo(() => {
    if (view === "landing") {
      return (
        <LandingPage
          setView={setView}
          onZipDrop={(file) => {
            setPendingZipFile(file);
            setView("scan");
          }}
        />
      );
    }
    if (view === "dashboard") {
      return <DashboardPage setView={setView} />;
    }
    if (view === "project-map") {
      return <ProjectMapPage setView={setView} />;
    }
    if (view === "env-doctor") {
      return <EnvDoctorPage setView={setView} />;
    }
    if (view === "route-check") {
      return <RouteCheckPage setView={setView} />;
    }
    if (view === "bug-bundle") {
      return <BugBundlePage setView={setView} />;
    }
    if (view === "features") {
      return <FeaturesPage setView={setView} />;
    }
    if (view === "faq") {
      return <FaqPage setView={setView} />;
    }
    if (view === "settings") {
      return <SettingsPage selectedTheme={selectedTheme} onThemeChange={saveThemePreference} setView={setView} />;
    }
    return (
      <PreflightPage
        setView={setView}
        initialZipFile={pendingZipFile}
        onInitialZipConsumed={() => setPendingZipFile(null)}
      />
    );
  }, [pendingZipFile, selectedTheme, themePreferenceSaved, view]);

  return renderedView;
}
