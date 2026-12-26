// Loaded into the app's server during browser tests, so that they never contact a real service.
// Push messages go to the stand-in for Supabase, which keeps them for the tests to read.
import http from "node:http";
import https from "node:https";

const PUSH = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

https.request = (options, done) => {
  if (!PUSH.test(options.hostname)) throw new Error(`Tests can't reach ${options.hostname}`);
  const to = encodeURIComponent(`https://${options.hostname}${options.path}`);
  return http.request({
    host: "127.0.0.1", port: process.env.FAKE_SUPABASE_PORT ?? 3199, method: "POST", path: `/test/push?to=${to}`, headers: options.headers,
  }, done);
};
