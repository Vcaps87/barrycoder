const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const stripeKey = import.meta.env.STRIPE_SECRET_KEY;
const apiUrl = import.meta.env.VITE_API_URL;
const localUrl = "http://localhost:5173";

export function App() {
  return <main>{supabaseUrl && supabaseKey && stripeKey && apiUrl && localUrl}</main>;
}
