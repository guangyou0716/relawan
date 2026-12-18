import type { Child } from "hono/jsx";

interface LayoutProps {
  title: string;
  activeNav?: "board" | "my-shifts" | "coordinator";
  children: Child;
}

export function Layout({ title, activeNav, children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} — Relawan</title>
        <link rel="stylesheet" href="/static/app.css" />
      </head>
      <body>
        <a class="skip-link" href="#main-content">
          Skip to main content
        </a>
        <header class="site-header">
          <div class="container header-inner">
            <a class="brand" href="/">
              <span class="brand-mark" aria-hidden="true">
                R
              </span>
              <span>
                Relawan <span class="brand-tag">Volunteer Shift Roster</span>
              </span>
            </a>
            <nav class="site-nav" aria-label="Primary">
              <a
                class="nav-link"
                href="/"
                aria-current={activeNav === "board" ? "page" : undefined}
              >
                Open shifts
              </a>
              <a
                class="nav-link"
                href="/my-shifts"
                aria-current={activeNav === "my-shifts" ? "page" : undefined}
              >
                My shifts
              </a>
              <a
                class="nav-link"
                href="/coordinator"
                aria-current={activeNav === "coordinator" ? "page" : undefined}
              >
                Coordinator
              </a>
            </nav>
          </div>
        </header>
        <main id="main-content" class="container">
          {children}
        </main>
        <footer class="site-footer">
          <div class="container footer-inner">
            <span>Relawan — Community &amp; NGO volunteer shift coordination</span>
            <span>Synthetic sample data only · All times in MYT (UTC+8)</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
