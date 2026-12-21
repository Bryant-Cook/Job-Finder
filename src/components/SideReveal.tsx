"use client";
// src/components/SideReveal.tsx
// Animates the side tile groups in as they scroll into view. The early script
// in the layout adds "tiles-wait" to <body> (not with reduced motion), which
// hides the side tiles until this marks each one "is-in".

import { useEffect } from "react";

export default function SideReveal() {
  useEffect(() => {
    if (!document.body.classList.contains("tiles-wait")) return;
    const tiles = document.querySelectorAll(".backdrop--sides .tile:not(.tile--gap)");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    tiles.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);
  return null;
}
