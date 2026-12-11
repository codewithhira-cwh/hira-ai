import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chatRouter from "./routes/chat.js";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.resolve(currentDir, "../frontend")));
app.get("/api/health", (_req, res) => {
  const providerConfigured = Boolean(process.env.AI_API_KEY && process.env.AI_MODEL);
  res.json({
    ok: true,
    name: "HIRA AI API",
    status: "chat-ready",
    providerConfigured
  });
});
app.use("/api/chat", chatRouter);

app.listen(port, () => {
  console.log(`HIRA AI running at http://localhost:${port}`);
});
