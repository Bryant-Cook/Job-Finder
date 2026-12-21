// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import Backdrop from "@/components/Backdrop";
import SideReveal from "@/components/SideReveal";
import SiteNav from "@/components/SiteNav";
import ThemeToggle from "@/components/ThemeToggle";
import "@/styles/main.scss";

export const metadata: Metadata = {
  // Job sites see that a click came from this site (the address only, never the search).
  referrer: "strict-origin-when-cross-origin",
  title: "Job Finder",
  description: "Search open jobs from companies' own job boards by title, skills, location, distance, remote, and salary.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#10141a" },
  ],
};

// Runs before the first paint, so the page never flashes the wrong theme.
// Dark is the default. The light theme shows only after you turn dark mode off.
const themeScript = `try{if(localStorage.getItem("theme")!=="light")document.body.classList.add("dark-theme")}catch(e){document.body.classList.add("dark-theme")}if(window.IntersectionObserver&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.body.classList.add("tiles-wait")`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/plex-sans.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Backdrop />
        <SideReveal />
        <header className="site-header">
          <div className="container site-header__inner">
            <p className="site-header__name">
              {/* The favicon's target grid, drawn inline so it stays sharp. Decorative. */}
              <svg className="site-header__mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
                <rect width="32" height="32" rx="7" fill="#10141a" />
                <g transform="translate(5 5)">
                  <rect width="6" height="6" rx="1.2" fill="#2e2547" />
                  <rect x="8" width="6" height="6" rx="1.2" fill="#c3a6ff" />
                  <rect x="16" width="6" height="6" rx="1.2" fill="#2e2547" />
                  <rect y="8" width="6" height="6" rx="1.2" fill="#c3a6ff" />
                  <rect x="8" y="8" width="6" height="6" rx="1.2" fill="#f1e8ff" />
                  <rect x="16" y="8" width="6" height="6" rx="1.2" fill="#c3a6ff" />
                  <rect y="16" width="6" height="6" rx="1.2" fill="#2e2547" />
                  <rect x="8" y="16" width="6" height="6" rx="1.2" fill="#c3a6ff" />
                  <rect x="16" y="16" width="6" height="6" rx="1.2" fill="#2e2547" />
                </g>
              </svg>
              Job Finder
            </p>
            <SiteNav current="jobs" />
            <ThemeToggle />
          </div>
        </header>
        <main id="main" className="container main">
          {children}
        </main>
        <footer className="container site-footer">
          <p className="muted">Jobs come from public Greenhouse, Lever, and Ashby job boards, from USAJOBS, from <a href="https://remotive.com/">Remotive</a> and <a href="https://himalayas.app/">Himalayas</a> (remote jobs), and from other job sites through <a href="https://jooble.org/">Jooble</a>. You apply on each employer&apos;s own site: nothing is sent for you. City data from <a href="https://www.geonames.org/">GeoNames</a> (CC BY 4.0).</p>
        </footer>
      </body>
    </html>
  );
}
