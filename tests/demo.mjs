// Runs the last production build with sample data and no Supabase project, on this computer only.
// Everything is kept in memory and disappears when it stops. Never deploy this.
//   npm run build, then: node tests/demo.mjs
import { spawn } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const [app = ROOT, port = "3000"] = process.argv.slice(2);
process.env.FAKE_SUPABASE_PORT = "3299";
process.env.FAKE_SUPABASE_PASSWORD = "demo1234";

await import("./e2e/fake-supabase.mjs");
const { apiFor, day, seedMoney, seedYear } = await import("./e2e/helpers.ts");
await seedYear("demo@example.test");
await seedMoney("demo@example.test");
// Far enough away to have something to project.
await (await apiFor("demo@example.test")).rpc("create_goal", {
  p_id: crypto.randomUUID(), p_name: "House deposit", p_description: "", p_target: "500000", p_starts_on: day(-60), p_target_date: day(900),
  p_priority: "high", p_icon: "house", p_starting: null,
});

const server = spawn(
  process.execPath,
  [path.join(ROOT, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port],
  {
    cwd: path.resolve(app),
    stdio: "inherit",
    env: {
      ...process.env,
      SUPABASE_URL: "http://127.0.0.1:3299", SUPABASE_PUBLISHABLE_KEY: "stub-publishable",
      SUPABASE_SECRET_KEY: "stub-secret", SITE_URL: `http://localhost:${port}`,
    },
  },
);
server.on("exit", (code) => process.exit(code ?? 0));
console.log(`Demo: http://localhost:${port}  (demo@example.test / demo1234)`);
