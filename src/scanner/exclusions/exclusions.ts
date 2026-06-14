const excludedDirectories = [
  "node_modules/",
  ".git/",
  ".next/",
  "dist/",
  "build/",
  "coverage/",
  "vendor/",
  ".cache/",
  "tmp/",
];

const binaryExtensions = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".pdf",
  ".zip",
  ".mp4",
  ".mp3",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
];

export function shouldExcludeFile(path: string, size: number) {
  const normalized = path.replace(/\\/g, "/").replace(/^\/+/, "");
  const lower = normalized.toLowerCase();

  if (excludedDirectories.some((directory) => lower.includes(directory))) {
    return true;
  }

  if (lower.endsWith(".lock")) {
    return true;
  }

  if (binaryExtensions.some((extension) => lower.endsWith(extension))) {
    return true;
  }

  return size > 600_000;
}
