const appUrl = process.env.NEXT_PUBLIC_APP_URL;

export default function Page() {
  async function createReport() {
    await fetch("/api/report/create", {
      method: "POST",
    });
  }

  void createReport;

  return <main>Barry Coder fixture for {appUrl}</main>;
}
