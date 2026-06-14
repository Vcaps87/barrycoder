const localApiUrl = "http://localhost:3000";
const configuredApiUrl = import.meta.env.VITE_API_URL;

export async function createReport() {
  await fetch("/api/report/create", {
    method: "POST",
  });

  return configuredApiUrl || localApiUrl;
}
