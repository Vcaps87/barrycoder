import JSZip from "jszip";
import { shouldExcludeFile } from "./exclusions/exclusions";
import type { ProjectFile, ProjectInput } from "./types";

async function readTextFile(file: File) {
  return file.text();
}

function cleanPath(path: string) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

export async function readZipProject(file: File): Promise<ProjectInput> {
  if (!file.name.toLowerCase().endsWith(".zip")) {
    throw new Error("Please upload a ZIP file or choose a folder.");
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch {
    throw new Error("Barry could not read that ZIP file. Please choose a valid .zip archive.");
  }

  const files: ProjectFile[] = [];

  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length === 0) {
    throw new Error("Barry could not find any files in this ZIP.");
  }

  for (const entry of entries) {
    const path = cleanPath(entry.name);
    if (shouldExcludeFile(path, 0)) {
      continue;
    }

    const content = await entry.async("string");
    if (shouldExcludeFile(path, content.length)) {
      continue;
    }

    files.push({ path, size: content.length, content });
  }

  if (files.length === 0) {
    throw new Error("This ZIP only contains ignored folders or files, such as node_modules, .git, build output, lock files, media, or binary files.");
  }

  return {
    name: file.name.replace(/\.zip$/i, ""),
    files,
  };
}

export async function readFolderProject(fileList: FileList): Promise<ProjectInput> {
  const selectedFiles = Array.from(fileList);
  if (selectedFiles.length === 0) {
    throw new Error("Barry could not find any files in that folder.");
  }

  const files: ProjectFile[] = [];
  const firstPath = selectedFiles[0]
    ? cleanPath((selectedFiles[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? selectedFiles[0].name)
    : "project";

  for (const file of selectedFiles) {
    const webkitPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const path = cleanPath(webkitPath || file.name);
    if (shouldExcludeFile(path, file.size)) {
      continue;
    }

    files.push({
      path,
      size: file.size,
      content: await readTextFile(file),
    });
  }

  if (files.length === 0) {
    throw new Error("That folder only contains ignored files, such as node_modules, .git, build output, lock files, media, or binary files.");
  }

  return {
    name: firstPath.split("/")[0] || "project",
    files,
  };
}
