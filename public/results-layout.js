(function () {
  var out = document.getElementById('out');
  if (!out) return;
  var opts = { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] };
  var observer = new MutationObserver(build);

  function el(tag, css, text) {
    var e = document.createElement(tag);
    e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  function build() {
    observer.disconnect();
    var old = out.querySelector('#results-cards');
    if (old) old.remove();
    var table = out.querySelector('table');
    if (table && table.rows.length > 1) {
      var grid = el('div', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:12px');
      grid.id = 'results-cards';
      var heads = Array.from(table.rows[0].cells).map(function (c) { return c.textContent.trim(); });
      Array.from(table.rows).slice(1).forEach(function (row) {
        var card = el('div', 'background:var(--tint);border-radius:10px;padding:10px 12px');
        card.appendChild(el('div', 'font-size:.82rem;color:var(--muted)', row.cells[0].textContent));
        Array.from(row.cells).forEach(function (cell, i) {
          if (i === 0 || cell.style.display === 'none') return;
          var isError = heads[i] === 'typical error';
          var text = isError ? 'error ' + cell.textContent : cell.textContent + ' ' + heads[i];
          card.appendChild(el('div', isError ? 'font-size:.8rem;color:var(--muted)' : 'font-size:1.2rem;font-weight:700', text));
        });
        grid.appendChild(card);
      });
      table.style.display = 'none';
      out.prepend(grid);
    }
    observer.observe(out, opts);
  }

  build();
})();