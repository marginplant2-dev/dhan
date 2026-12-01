import { useState } from 'react';

/** A read-only link field with a Copy button. */
export function CopyLink({ link, label }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard access (http, old browser): let them copy it by hand.
      window.prompt('Copy this link:', link);
    }
  };

  return (
    <div className="mp-copy">
      <input
        className="mp-input"
        readOnly
        value={link || ''}
        aria-label={label}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className="mp-btn mp-btn--primary" onClick={copy} disabled={!link}>
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

export function Pager({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="mp-pager" aria-label="Pages">
      <button type="button" className="mp-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="mp-muted">Page {page} of {pages}</span>
      <button type="button" className="mp-btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}
