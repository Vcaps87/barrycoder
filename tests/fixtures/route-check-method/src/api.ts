import axios from "axios";

export async function loadUser() {
  await fetch("/api/users/123", {
    method: "POST",
  });

  await axios.get("http://localhost:3000/api/health");
}
