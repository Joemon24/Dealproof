import React, { useState } from "react";

export function Brand({ onHome }) {
  return (
    <a className="brand" href="/" onClick={onHome} aria-label="DealProof home">
      <img src="/dealproof.svg" alt="" width="36" height="36" />
      <span>DealProof</span>
    </a>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  function switchTheme() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#f1f2e9" : "#141614");
    try {
      localStorage.setItem("dealproof-theme", next);
    } catch {}
    setDark(!dark);
  }
  return (
    <button
      type="button"
      className="secondary theme-toggle"
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      onClick={switchTheme}
    >
      <span aria-hidden="true" className="theme-indicator" />
      <span>{dark ? "Dark" : "Light"}</span>
    </button>
  );
}

export function SiteFooter({ contact, onHome }) {
  return (
    <footer className="site-footer" id="contact">
      <span>© {new Date().getFullYear()} DealProof</span>
      <div className="footer-links">
        <a href="/" onClick={onHome}>
          Home
        </a>
        {contact?.email && (
          <a href={`mailto:${contact.email}`}>{contact.email}</a>
        )}
        {contact?.phone && <a href={`tel:${contact.phone}`}>{contact.phone}</a>}
        {contact?.demo && <small>Demo contact examples</small>}
      </div>
    </footer>
  );
}

export function NotFound() {
  document.title = "Page not found | DealProof";
  return (
    <div className="public-shell">
      <header className="public-header">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="not-found">
        <p className="eyebrow">404 · PAGE NOT FOUND</p>
        <h1>This page is unavailable.</h1>
        <p>Check the address or return to your DealProof workspace.</p>
        <a href="/" className="button-link">
          Return to DealProof
        </a>
      </main>
      <SiteFooter />
    </div>
  );
}
