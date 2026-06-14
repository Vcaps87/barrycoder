import JSZip from "jszip";

export const demoProjectZipName = "barry-coder-demo-project.zip";

export const demoProjectFiles = [
  {
    path: "barry-coder-demo-project/README.md",
    content: `# Barry Demo Project

This is a deliberately messy demo app for testing Barry Coder.

Use it to try:

- Preflight
- Project Map
- Env Doctor
- Route Check
- Bug Bundle

Known intentional issues:

- Public env names that look secret-like.
- Real-looking values in .env.example.
- A hard-coded localhost API URL.
- Frontend API calls that do not match backend routes.
- Missing production start metadata.

For Bug Bundle, copy the contents of BUG-ERROR.txt into the error field.
`,
  },
  {
    path: "barry-coder-demo-project/BUG-ERROR.txt",
    content: `Failed to fetch: POST /api/reports/create returned 404

Console:
TypeError: Cannot read properties of undefined (reading 'VITE_API_SECRET')
    at createReport (src/lib/api.ts:8:32)
    at HTMLButtonElement.handleCreateReport (src/App.tsx:14:9)

Reproduction steps:
1. Run npm run dev.
2. Open the dashboard.
3. Click "Create report".
4. The request fails and the report never saves.
`,
  },
  {
    path: "barry-coder-demo-project/AI-PROMPT-NOTES.md",
    content: `# Notes For Testing Bug Bundle

Paste BUG-ERROR.txt into Bug Bundle and upload this ZIP as project context.

Barry should point the coding assistant toward:

- src/App.tsx
- src/lib/api.ts
- app/api/report/create/route.ts
- app/api/users/[id]/route.ts
- .env.example
`,
  },
  {
    path: "barry-coder-demo-project/package.json",
    content: `{
  "name": "barry-demo-broken-app",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "@vitejs/plugin-react": "latest",
    "express": "latest",
    "openai": "latest",
    "react": "latest",
    "react-dom": "latest",
    "stripe": "latest",
    "vite": "latest"
  },
  "devDependencies": {
    "typescript": "latest",
    "vitest": "latest"
  }
}
`,
  },
  {
    path: "barry-coder-demo-project/.env.example",
    content: `VITE_API_URL=http://localhost:3000
VITE_API_SECRET=real-looking-secret-value-12345
STRIPE_SECRET_KEY=sk_live_fake_demo_key_123456789
OPENAI_API_KEY=
UNUSED_FLAG=true
DUPLICATE_NAME=one
DUPLICATE_NAME=two
`,
  },
  {
    path: "barry-coder-demo-project/index.html",
    content: `<div id="root"></div>
<script type="module" src="/src/App.tsx"></script>
`,
  },
  {
    path: "barry-coder-demo-project/src/main.tsx",
    content: `import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

createRoot(document.getElementById("root")!).render(<App />);
`,
  },
  {
    path: "barry-coder-demo-project/src/App.tsx",
    content: `import { createReport, loadUser } from "./lib/api";

export default function App() {
  async function handleCreateReport() {
    await createReport({ title: "Quarterly demo report" });
  }

  async function handleLoadUser() {
    await loadUser("42");
  }

  return (
    <main>
      <h1>Demo Dashboard</h1>
      <button onClick={handleCreateReport}>Create report</button>
      <button onClick={handleLoadUser}>Load user</button>
    </main>
  );
}
`,
  },
  {
    path: "barry-coder-demo-project/src/lib/api.ts",
    content: `const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
const browserSecret = import.meta.env.VITE_API_SECRET;

export async function createReport(input: { title: string }) {
  return fetch("http://localhost:3000/api/reports/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Demo-Secret": browserSecret,
    },
    body: JSON.stringify(input),
  });
}

export async function loadUser(id: string) {
  return fetch(\`/api/users/\${id}\`, {
    method: "POST",
  });
}

export async function createBillingSession() {
  return fetch(\`\${API_URL}/api/billing/session\`, {
    method: "POST",
  });
}
`,
  },
  {
    path: "barry-coder-demo-project/app/api/report/create/route.ts",
    content: `export async function GET() {
  return Response.json({ status: "ok" });
}
`,
  },
  {
    path: "barry-coder-demo-project/app/api/users/[id]/route.ts",
    content: `export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return Response.json({ id: params.id, name: "Demo User" });
}
`,
  },
  {
    path: "barry-coder-demo-project/server.js",
    content: `import express from "express";

const app = express();

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/report/create", (_req, res) => {
  res.json({ created: true });
});

app.listen(3000, () => {
  console.log("Demo API listening on http://localhost:3000");
});
`,
  },
] as const;

export async function createDemoProjectZipBlob() {
  const zip = new JSZip();

  for (const file of demoProjectFiles) {
    zip.file(file.path, file.content);
  }

  return zip.generateAsync({ type: "blob" });
}

export async function downloadDemoProjectZip() {
  const blob = await createDemoProjectZipBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = demoProjectZipName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
