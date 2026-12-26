"use client";

/** The last resort, when even the page frame fails. The app's styles aren't available here. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "dark" }}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", lineHeight: 1.5 }}>
        <title>Something went wrong · Financer</title>
        <main role="alert" style={{ maxWidth: "24rem", margin: "0 auto", padding: "20vh 1rem" }}>
          <h1 style={{ fontSize: "1.5rem" }}>Something went wrong</h1>
          <p>This is usually temporary. Your records stay where they are.</p>
          <button onClick={() => retry()} style={{ font: "inherit", padding: "0.5rem 1rem" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
