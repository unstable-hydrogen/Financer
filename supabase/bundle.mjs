// Joins the migrations into one file, to paste into the SQL Editor of a new Supabase project.
// Either all of it is applied or, if anything fails, none of it.
//   npm run db:bundle
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const MIGRATIONS = path.join(import.meta.dirname, "migrations");

export function bundle() {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  const parts = files.map((f) => `-- ===== ${f} =====\n${readFileSync(path.join(MIGRATIONS, f), "utf8")}`);
  return `begin;\n\n${parts.join("\n")}\ncommit;\n`;
}

if (process.argv[1] === import.meta.filename) {
  const target = path.join(import.meta.dirname, ".temp", "setup.sql");
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, bundle());
  console.log(`Wrote ${target}\nPaste its contents into the SQL Editor of a new Supabase project and run it once.`);
}
