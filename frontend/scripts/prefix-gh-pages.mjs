import fs from "node:fs";
import path from "node:path";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
if (!base) process.exit(0);

const outDir = path.resolve("out");
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(css|html)$/.test(entry.name)) {
      let text = fs.readFileSync(full, "utf8");
      if (entry.name.endsWith(".css")) {
        text = text.replace(/url\(\/(?!_next\/)/g, `url(${base}/`);
        fs.writeFileSync(full, text, "utf8");
      }
    }
  }
}
walk(outDir);
console.log("Prefixed CSS asset URLs with", base);
