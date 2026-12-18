export const APP_CSS = `*,
*::before,
*::after {
  box-sizing: border-box;
}

:root {
  --bg: #f6f5f1;
  --surface: #ffffff;
  --surface-alt: #f0f3f2;
  --ink: #162020;
  --muted: #465454;
  --border: #d7dfdf;
  --accent: #0d5555;
  --accent-hover: #093e3e;
  --accent-soft: #e3f1f0;
  --open-bg: #e1f3e8;
  --open-ink: #14532d;
  --warn-bg: #fef3c7;
  --warn-ink: #78350f;
  --full-bg: #fee2e2;
  --full-ink: #7f1d1d;
  --radius: 12px;
  --shadow: 0 1px 2px rgba(22, 32, 32, 0.06), 0 4px 16px rgba(22, 32, 32, 0.04);
}

html {
  font-size: 16px;
  background: var(--bg);
  color: var(--ink);
}

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  line-height: 1.55;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  background: var(--accent);
  color: #ffffff;
  padding: 0.75rem 1rem;
  z-index: 100;
  text-decoration: none;
  font-weight: 600;
}

.skip-link:focus {
  left: 0.75rem;
  top: 0.75rem;
  border-radius: 6px;
}

.container {
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  padding: 0 1rem;
}

.site-header {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 64px;
  flex-wrap: wrap;
  padding-top: 0.5rem;
  padding-bottom: 0.5rem;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  text-decoration: none;
  color: var(--ink);
  font-weight: 700;
  font-size: 1.15rem;
  min-height: 44px;
}

.brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--accent);
  color: #ffffff;
  font-weight: 800;
  font-size: 1rem;
  letter-spacing: -0.02em;
}

.brand-tag {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--muted);
}

.site-nav {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.nav-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 0.85rem;
  border-radius: 8px;
  text-decoration: none;
  color: var(--ink);
  font-weight: 600;
  font-size: 0.95rem;
}

.nav-link:hover,
.nav-link:focus-visible {
  background: var(--accent-soft);
  color: var(--accent);
}

main {
  flex: 1;
  padding: 1.75rem 0 3rem;
}

.hero {
  margin-bottom: 1.5rem;
}

.hero h1 {
  margin: 0 0 0.4rem;
  font-size: clamp(1.55rem, 3vw, 2.15rem);
  line-height: 1.2;
  letter-spacing: -0.02em;
}

.hero p {
  margin: 0;
  color: var(--muted);
  max-width: 68ch;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.85rem;
  margin-bottom: 1.5rem;
}

.kpi-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.95rem 1.1rem;
  box-shadow: var(--shadow);
}

.kpi-label {
  display: block;
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
  margin-bottom: 0.2rem;
}

.kpi-value {
  font-size: 1.65rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.15;
}

.filter-panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.15rem;
  margin-bottom: 1.5rem;
  box-shadow: var(--shadow);
}

.filter-form {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto auto;
  gap: 0.75rem;
  align-items: end;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.field label {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--ink);
}

.field input[type="search"],
.field select {
  width: 100%;
  min-height: 44px;
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--ink);
  font-size: 0.95rem;
}

.field input:focus-visible,
.field select:focus-visible,
.btn:focus-visible,
.checkbox-label:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 44px;
  padding: 0 0.5rem;
  font-size: 0.92rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.checkbox-label input[type="checkbox"] {
  width: 18px;
  height: 18px;
  accent-color: var(--accent);
}

.filter-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0.55rem 1.05rem;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 0.94rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
}

.btn-primary {
  background: var(--accent);
  color: #ffffff;
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-secondary {
  background: var(--surface-alt);
  color: var(--ink);
  border-color: var(--border);
}

.btn-secondary:hover {
  background: #e3ebeb;
}

.event-list {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.event-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.35rem;
  box-shadow: var(--shadow);
}

.event-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 0.75rem;
  flex-wrap: wrap;
}

.event-title {
  margin: 0 0 0.25rem;
  font-size: 1.22rem;
  line-height: 1.3;
}

.event-title a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--ink);
  text-decoration: none;
}

.event-title a:hover,
.event-title a:focus-visible {
  color: var(--accent);
  text-decoration: underline;
}

.event-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.1rem;
  font-size: 0.9rem;
  color: var(--muted);
}

.event-summary {
  margin: 0 0 1rem;
  color: var(--muted);
  font-size: 0.95rem;
}

.shift-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.shift-row {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) minmax(0, 0.9fr) auto;
  gap: 0.75rem;
  align-items: center;
  padding: 0.8rem 0.95rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.shift-role {
  font-weight: 700;
  color: var(--ink);
}

.shift-time {
  font-size: 0.9rem;
  color: var(--muted);
}

.shift-capacity {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.88rem;
  color: var(--ink);
}

.shift-meter {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  appearance: none;
  border: none;
  background: #d7dfdf;
}

.shift-meter::-webkit-progress-bar {
  background: #d7dfdf;
  border-radius: 999px;
}

.shift-meter::-webkit-progress-value {
  background: var(--accent);
  border-radius: 999px;
}

.shift-meter::-moz-progress-bar {
  background: var(--accent);
  border-radius: 999px;
}

.badge {
  display: inline-flex;
  align-items: center;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
}

.badge-open {
  background: var(--open-bg);
  color: var(--open-ink);
}

.badge-warn {
  background: var(--warn-bg);
  color: var(--warn-ink);
}

.badge-full {
  background: var(--full-bg);
  color: var(--full-ink);
}

.shift-notes {
  margin: 0.35rem 0 0;
  font-size: 0.88rem;
  color: var(--muted);
}

.back-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--accent);
  font-weight: 600;
  text-decoration: none;
  margin-bottom: 0.5rem;
}

.back-link:hover,
.back-link:focus-visible {
  text-decoration: underline;
}

.detail-shift-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1rem;
}

.detail-shift-card {
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1rem 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.detail-shift-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
}

.detail-shift-top h3 {
  margin: 0;
  font-size: 1.05rem;
}

.empty-state {
  background: var(--surface);
  border: 1px dashed var(--border);
  border-radius: var(--radius);
  padding: 2rem 1.25rem;
  text-align: center;
  color: var(--muted);
}

.empty-state h2 {
  margin: 0 0 0.4rem;
  color: var(--ink);
  font-size: 1.2rem;
}

.site-footer {
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 1.1rem 0;
  font-size: 0.86rem;
  color: var(--muted);
}

.footer-inner {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

@media (max-width: 820px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .filter-form {
    grid-template-columns: 1fr;
  }

  .shift-row {
    grid-template-columns: 1fr;
    gap: 0.45rem;
  }

  .detail-shift-grid {
    grid-template-columns: 1fr;
  }
}

.nav-link[aria-current="page"] {
  background: var(--accent-soft);
  color: var(--accent);
}

.field input[type="text"],
.field input[type="email"] {
  width: 100%;
  min-height: 44px;
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--ink);
  font-size: 0.95rem;
}

.banner {
  border-radius: var(--radius);
  padding: 0.9rem 1.1rem;
  margin-bottom: 1.25rem;
  border: 1px solid var(--border);
  font-size: 0.95rem;
  font-weight: 600;
}

.banner-success {
  background: var(--open-bg);
  color: var(--open-ink);
  border-color: #b7e4c7;
}

.banner-info {
  background: var(--warn-bg);
  color: var(--warn-ink);
  border-color: #f6d57a;
}

.banner-error {
  background: var(--full-bg);
  color: var(--full-ink);
  border-color: #f5b5b5;
}

.signup-details {
  margin-top: 0.5rem;
  border-top: 1px solid var(--border);
  padding-top: 0.65rem;
}

.signup-details summary {
  list-style: none;
}

.signup-details summary::-webkit-details-marker {
  display: none;
}

.signup-form {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin-top: 0.75rem;
  padding: 0.85rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.form-error {
  margin: 0;
  padding: 0.6rem 0.75rem;
  border-radius: 8px;
  background: var(--full-bg);
  color: var(--full-ink);
  font-size: 0.88rem;
  font-weight: 600;
}

.btn-danger {
  background: #991b1b;
  color: #ffffff;
}

.btn-danger:hover {
  background: #7f1d1d;
}

.badge-muted {
  background: #e5eaea;
  color: #364545;
}

.lookup-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.75rem;
  align-items: end;
}

.lookup-hint {
  margin: 0.6rem 0 0;
  font-size: 0.88rem;
  color: var(--muted);
}

.lookup-hint code {
  background: var(--surface-alt);
  padding: 0.12rem 0.38rem;
  border-radius: 4px;
  font-size: 0.86rem;
  color: var(--ink);
}

.my-shifts-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-bottom: 0.85rem;
}

.my-shifts-header h2 {
  margin: 0;
  font-size: 1.2rem;
}

.my-shifts-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.my-shift-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.15rem;
  box-shadow: var(--shadow);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.my-shift-info {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}

.my-shift-top {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.my-shift-event {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
}

.my-shift-event:hover,
.my-shift-event:focus-visible {
  color: var(--accent);
  text-decoration: underline;
}

.my-shift-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

@media (max-width: 640px) {
  .lookup-form {
    grid-template-columns: 1fr;
  }
}

.field input[type="password"],
.field input[type="date"],
.field input[type="time"],
.field input[type="number"],
.field textarea {
  width: 100%;
  min-height: 44px;
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--ink);
  font-size: 0.95rem;
  font-family: inherit;
}

.field textarea {
  min-height: 92px;
  resize: vertical;
}

.field textarea:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.coordinator-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1.25rem;
}

.hero-compact {
  margin-bottom: 0;
}

.admin-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.35rem;
  box-shadow: var(--shadow);
  margin-bottom: 1.25rem;
}

.auth-card {
  max-width: 480px;
}

.section-heading {
  margin: 0 0 0.9rem;
  font-size: 1.15rem;
  line-height: 1.3;
}

.admin-form {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.85rem;
}

.inline-actions {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.admin-shift-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 0.9rem 1rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.muted-note {
  margin: 0;
  color: var(--muted);
  font-size: 0.94rem;
}

@media (max-width: 640px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}

.badge-checked {
  background: #0d5c55;
  color: #ffffff;
}

.kpi-grid-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.checkin-roster {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.checkin-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  flex-wrap: wrap;
  padding: 0.85rem 1rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
}

.checkin-info {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.checkin-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.hours-filter-form {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  gap: 0.75rem;
  align-items: end;
}

.hours-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.hours-card {
  margin-bottom: 0;
}

.hours-entries {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.hours-entry-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.7rem 0.9rem;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.hours-entry-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
}

.hours-entry-link:hover,
.hours-entry-link:focus-visible {
  color: var(--accent);
  text-decoration: underline;
}

@media (max-width: 820px) {
  .kpi-grid-3 {
    grid-template-columns: 1fr;
  }

  .hours-filter-form {
    grid-template-columns: 1fr;
  }
}
`;
