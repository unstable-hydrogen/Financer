/** The outline of the dashboard, so nothing jumps when the figures arrive. */
export default function Loading() {
  return (
    <div role="status" data-wide className="@container">
      <span className="sr-only">Loading…</span>
      <div className="skeleton mb-10 h-8 w-56 rounded-lg" />
      <div className="skeleton h-[calc(100svh-10rem)] rounded-lg" />
    </div>
  );
}
