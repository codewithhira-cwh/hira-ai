import fs from "node:fs";

const source = fs.readFileSync("docs/roadmap.md", "utf8");
const headings = [...source.matchAll(/^## Phase (\d+) — (.+)$/gim)];
const phases = headings.map((h, i) => {
  const section = source.slice(h.index + h[0].length, headings[i + 1]?.index ?? source.length);
  const tasks = [...section.matchAll(/^\s*-\s.*?\[([ xX])\]/gm)];
  const done = tasks.filter(t => t[1].toLowerCase() === "x").length;
  return { n: Number(h[1]), title: h[2].trim(), done, total: tasks.length, complete: tasks.length > 0 && done === tasks.length };
});
const tasks = [...source.matchAll(/^\s*-\s.*?\[([ xX])\]/gm)];
const completed = tasks.filter(t => t[1].toLowerCase() === "x").length;
const pending = tasks.length - completed;
const percent = tasks.length ? Math.round(completed * 100 / tasks.length) : 0;
const esc = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const labels = [
  "REPOSITORY FOUNDATION", "AI CORE + REAL CHAT", "WEB EXPERIENCE",
  "DATABASE + AUTH", "MULTI-MODEL HUB", "MEMORY + FILE SYSTEM",
  "VOICE + AI AGENTS", "ANDROID APPLICATION", "SECURITY + LAUNCH"
];
const cards = phases.map((p, i) => {
  const x = 58 + (i % 3) * 365;
  const y = 285 + Math.floor(i / 3) * 185;
  const color = p.complete ? "#20e6a0" : "#ff526f";
  const sideA = p.complete ? "#075b47" : "#75213d";
  const sideB = p.complete ? "#0b7958" : "#a52e50";
  const status = p.complete ? "COMPLETE" : "IN PROGRESS";
  const label = esc(labels[p.n] || p.title.toUpperCase());
  return [
    '<g transform="translate(' + x + ' ' + y + ')" filter="url(#shadow)">',
    '<path d="M0 35 142 0 284 35 142 75Z" fill="' + color + '"/>',
    '<path d="M0 35 142 75 142 116 0 76Z" fill="' + sideA + '"/>',
    '<path d="M142 75 284 35 284 76 142 116Z" fill="' + sideB + '"/>',
    '<text x="142" y="32" text-anchor="middle" fill="#071526" font-size="17" font-weight="900">PHASE ' + p.n + '</text>',
    '<text x="142" y="56" text-anchor="middle" fill="#071526" font-size="12" font-weight="800">' + label + '</text>',
    '<text x="142" y="94" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="800">' + p.done + '/' + p.total + ' TASKS · ' + status + '</text>',
    '</g>'
  ].join("");
}).join("\n");

const svg = [
'<?xml version="1.0" encoding="UTF-8"?>',
'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900" role="img" aria-labelledby="title desc">',
'<title id="title">HIRA AI automatically generated 3D master roadmap</title>',
'<desc id="desc">' + completed + ' implemented tasks and ' + pending + ' pending tasks across ' + phases.length + ' phases.</desc>',
'<defs>',
'<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#070b18"/><stop offset=".55" stop-color="#101a35"/><stop offset="1" stop-color="#1b1030"/></linearGradient>',
'<linearGradient id="panel" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#172b52"/><stop offset="1" stop-color="#101a34"/></linearGradient>',
'<filter id="shadow" x="-30%" y="-30%" width="160%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation="9"/><feOffset dy="10"/><feComponentTransfer><feFuncA type="linear" slope=".5"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
'<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#7390ca" stroke-opacity=".1"/></pattern>',
'</defs>',
'<rect width="1200" height="900" rx="28" fill="url(#bg)"/><rect width="1200" height="900" rx="28" fill="url(#grid)"/>',
'<circle cx="1050" cy="100" r="180" fill="#6540cf" opacity=".12"/><circle cx="120" cy="780" r="180" fill="#00d6a0" opacity=".07"/>',
'<text x="62" y="66" fill="#8fa9e8" font-family="Arial,sans-serif" font-size="16" font-weight="700" letter-spacing="4">CODEWITHHIRA / AUTO-GENERATED ENGINEERING MAP</text>',
'<text x="62" y="125" fill="#ffffff" font-family="Arial,sans-serif" font-size="52" font-weight="900">HIRA AI</text>',
'<text x="64" y="158" fill="#b8c8ee" font-family="Arial,sans-serif" font-size="18">FULL MASTER ROADMAP · PHASE 0 — ' + (phases.length - 1) + '</text>',
'<g filter="url(#shadow)"><rect x="690" y="78" width="190" height="94" rx="16" fill="#102d2a" stroke="#20e6a0"/><text x="718" y="119" fill="#38f0ad" font-family="Arial,sans-serif" font-size="35" font-weight="900">' + completed + '</text><text x="718" y="147" fill="#d1f9e9" font-family="Arial,sans-serif" font-size="13" font-weight="700">IMPLEMENTED</text><rect x="900" y="78" width="190" height="94" rx="16" fill="#351b2a" stroke="#ff526f"/><text x="928" y="119" fill="#ff7890" font-family="Arial,sans-serif" font-size="35" font-weight="900">' + pending + '</text><text x="928" y="147" fill="#ffd4dd" font-family="Arial,sans-serif" font-size="13" font-weight="700">PENDING</text></g>',
'<text x="64" y="218" fill="#dce7ff" font-family="Arial,sans-serif" font-size="16" font-weight="800" letter-spacing="2">3D PHASE STRUCTURE</text>',
'<path d="M600 238 1150 420 600 602 50 420Z" fill="url(#panel)" stroke="#4267a8" stroke-opacity=".6"/>',
cards,
'<g transform="translate(64 850)"><rect width="1070" height="12" rx="6" fill="#263451"/><rect width="' + Math.round(1070 * percent / 100) + '" height="12" rx="6" fill="#20e6a0"/><text x="0" y="-13" fill="#dce7ff" font-family="Arial,sans-serif" font-size="14" font-weight="700">' + percent + '% IMPLEMENTATION CHECKLIST PROGRESS · ' + completed + '/' + tasks.length + ' TASKS</text></g>',
'<text x="64" y="890" fill="#9fb0d4" font-family="Arial,sans-serif" font-size="12">GREEN = ALL TASKS IN PHASE COMPLETE · RED = WORK REMAINS · GENERATED FROM docs/roadmap.md</text>',
'</svg>'
].join("\n");

fs.mkdirSync("docs/assets", { recursive: true });
fs.writeFileSync("docs/assets/hira-ai-roadmap-3d.svg", svg, "utf8");
console.log("Generated roadmap: " + completed + " implemented, " + pending + " pending, " + phases.length + " phases.");
