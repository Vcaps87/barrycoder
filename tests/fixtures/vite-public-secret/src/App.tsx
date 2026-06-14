const secret = import.meta.env.VITE_API_SECRET;

export function App() {
  return <main>{secret ? "configured" : "missing"}</main>;
}
