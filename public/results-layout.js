(function () {
  const out = document.getElementById('out');
  if (!out) return;

  function enhanceResults() {
    if (out.dataset.uiEnhanced === '1') return;
    const table = out.querySelector('table');
    if (!table) return;

    const rows = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.querySelectorAll('td').length >= 2);
    if (!rows.length) return;

    const grid = document.createElement('div');
    grid.id = 'results-cards';
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:12px;';

    rows.forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((c) => c.textContent.trim());
      const label = cells[0];
      const value = cells.slice(1).join(' / ');

      const card = document.createElement('div');
      card.style.cssText = 'background:#e6f1f3;border-radius:10px;padding:10px 12px;border:1px solid rgba(10,106,118,.18);';
      card.innerHTML = `<div style="font-size:.82rem;color:#4a6b72;">${label}</div><div style="font-size:1.05rem;font-weight:600;color:#0b2a30;margin-top:2px;">${value}</div>`;
      grid.appendChild(card);
    });

    table.style.display = 'none';
    out.prepend(grid);
    out.dataset.uiEnhanced = '1';
  }

  const observer = new MutationObserver(() => enhanceResults());
  observer.observe(out, { childList: true, subtree: true });
  enhanceResults();
})();
