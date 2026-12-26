import { pathToFileURL } from "node:url";
import { defineConfig } from "@playwright/test";
import { generateVAPIDKeys } from "web-push";

const PORT = 3100;
const vapid = generateVAPIDKeys();
process.env.CRON_SECRET = "stub-cron"; // read by tests/e2e/push.spec.ts
const env = {
  SUPABASE_URL: "http://127.0.0.1:3199",
  SUPABASE_PUBLISHABLE_KEY: "stub-publishable",
  SUPABASE_SECRET_KEY: "stub-secret",
  SITE_URL: `http://localhost:${PORT}`,
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  CRON_SECRET: process.env.CRON_SECRET,
  NODE_OPTIONS: `--import=${pathToFileURL("tests/e2e/no-internet.mjs")}`,
};

/** Runs against a production build, so run `npm run build` first. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 6,
  timeout: 25_000,
  use: {
    baseURL: env.SITE_URL,
    // Uses the installed browser; set E2E_CHANNEL=chromium after `npx playwright install`.
    channel: process.env.E2E_CHANNEL ?? "msedge",
    // Recording every test slows them all down. To look into a failure: npx playwright test --trace on
    trace: "off",
  },
  webServer: [
    { command: "node tests/e2e/fake-supabase.mjs", url: "http://127.0.0.1:3199/health" },
    { command: `npx next start -p ${PORT}`, url: `${env.SITE_URL}/login`, env },
  ],
});
