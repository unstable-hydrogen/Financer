"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A link that loads its page once the mouse reaches it, so that the page is ready as it turns in. Next.js would otherwise preload every
 * link on the screen, which made about 30 extra requests for each page someone opened.
 */
export default function Link({ onMouseEnter, ...props }: ComponentProps<typeof NextLink>) {
  const [near, setNear] = useState(false);
  return (
    <NextLink
      prefetch={near}
      onMouseEnter={(event) => {
        setNear(true);
        onMouseEnter?.(event);
      }}
      {...props}
    />
  );
}
