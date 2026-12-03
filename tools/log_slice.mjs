// Append a <15-line slice entry to log.md using the current HEAD hash, then (optionally) commit it.
// Usage: node tools/log_slice.mjs "<Slice XX>" "<completed>" "<checks>" "<decisions>" "<next step>"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const [title, completed, checks, decisions, next, model = "Gemini 4 Neon (High)"] = process.argv.slice(2);
const hash = execSync("git log -n 1 --format=%h").toString().trim();
const msg = execSync("git log -n 1 --format=%s").toString().trim();
const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
const entry = `
## [${ts}] ${title} — ${model}
- **Status:** COMPLETE
- **Completed:** ${completed}
- **Checks:** ${checks}
- **Decisions / Blockers:** ${decisions}
- **Last Commit:** \`${hash}\` — \`${msg}\`
- **EXACT NEXT STEP:** ${next}
`;
// keep the template comment last: insert before it
let log = readFileSync("log.md", "utf8");
const marker = "<!-- ENTRY TEMPLATE";
const i = log.indexOf(marker);
if (i >= 0) log = log.slice(0, i) + entry.trimStart() + "\n" + log.slice(i);
else log += entry;
writeFileSync("log.md", log);
console.log(entry);
