export default function Loading() {
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">Loading…</span>
      <div className="skeleton h-8 w-48 rounded-lg" />
      <div className="skeleton h-56 rounded-lg" />
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="skeleton h-44 rounded-lg" />
        <div className="skeleton h-44 rounded-lg" />
      </div>
    </div>
  );
}
