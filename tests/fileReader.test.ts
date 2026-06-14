import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readZipProject } from "../src/scanner/fileReader";

async function zipFile(name: string, entries: Record<string, string>) {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) {
    zip.file(path, content);
  }
  const bytes = await zip.generateAsync({ type: "uint8array" });
  return new File([bytes], name, { type: "application/zip" });
}

describe("readZipProject upload errors", () => {
  it("rejects non-ZIP files with a plain-English message", async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });

    await expect(readZipProject(file)).rejects.toThrow("Please upload a ZIP file or choose a folder.");
  });

  it("rejects empty ZIP files", async () => {
    const file = await zipFile("empty.zip", {});

    await expect(readZipProject(file)).rejects.toThrow("Barry could not find any files in this ZIP.");
  });

  it("rejects ZIPs that only contain excluded files", async () => {
    const file = await zipFile("excluded.zip", {
      "node_modules/pkg/index.js": "module.exports = {}",
      "dist/bundle.js": "console.log('generated')",
    });

    await expect(readZipProject(file)).rejects.toThrow("This ZIP only contains ignored folders or files");
  });
});
