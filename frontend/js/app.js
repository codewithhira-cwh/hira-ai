const status = document.querySelector("#api-status");

try {
  const response = await fetch("/api/health");
  if (!response.ok) throw new Error("API unavailable");
  const data = await response.json();
  status.textContent = data.ok ? "API connected · foundation ready" : "API status unavailable";
} catch {
  status.textContent = "API not reachable · start the server with npm run dev";
}
