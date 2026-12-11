import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import chatRouter from "./routes/chat.js";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

// Render and similar hosts sit behind a trusted reverse proxy.
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.resolve(currentDir, "../frontend")));

app.get("/api/health", (_req, res) => {
  const providerConfigured = Boolean(process.env.AI_API_KEY && process.env.AI_MODEL);
  res.json({
    ok: true,
    name: "HIRA AI API",
    status: providerConfigured ? "chat-ready" : "backend-ready",
    providerConfigured
  });
});

app.use("/api/chat", chatRouter);

export default app;

// Importing the app in tests must not start a background server.
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`HIRA AI listening on port ${port}`);
  });
}
