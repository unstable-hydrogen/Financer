import type { MetadataRoute } from "next";

/** Lets people install Financer on a phone or computer. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Financer",
    short_name: "Financer",
    description: "Track savings, goals, lending and reminders in one private place.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#0d0e0f",
    theme_color: "#0d0e0f",
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Add savings", url: "/savings/add" },
      { name: "Record repayment", url: "/lending/repay" },
      { name: "Create reminder", url: "/reminders/new" },
    ],
  };
}
