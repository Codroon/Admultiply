/* Rules a linter does not know about.

     node scripts/check-house-rules.mjs

   1. No em or en dashes in anything a customer reads, or in the code.
   2. None of the stock "AI" icons.
   3. Nothing that looks like a real key. This repository has been public. */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "src", "spike", "supabase", "scripts", "e2e", ".github"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((f) => /\.(tsx?|mjs|js|css|py|html|sql|ya?ml)$/.test(f));

// Written as numbers and in pieces, so this file does not break its own rules.
const RULES = [
  [/[\u2013\u2014]/, "an em or en dash"],
  [new RegExp(["Spark" + "les", "Wand" + "2", "Brain" + "Circuit"].join("|")), "a stock AI icon"],
  [/\b(sk|rk)_live_[A-Za-z0-9]{8}|\bwhsec_[A-Za-z0-9]{16}|\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{12}|\bsk-proj-[\w-]{20}|eyJ[\w-]{20,}\.eyJ[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY/, "something that looks like a key"],
];

// Looks for a dash at the end of a spoken clause, so it has to name them.
const EXCUSED = new Set(["spike/transcribe.py"]);

let broken = 0;
for (const file of files) {
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const [rule, what] of RULES) {
        if (!rule.test(line) || (EXCUSED.has(file) && what.includes("dash"))) continue;
        broken += 1;
        // Where, and never what: a key must not end up in the log as well.
        console.log(`${file}:${i + 1} has ${what}`);
      }
    });
}
console.log(broken ? `${broken} to fix` : `${files.length} files, all fine`);
process.exit(broken ? 1 : 0);
