(function () {
  var out = document.getElementById('out');
  if (!out) return;

  var unit = 'cm';
  try { unit = localStorage.getItem('darziUnit') || 'cm'; } catch (e) {}

  var bar = document.createElement('div');
  bar.className = 'btns';
  bar.style.display = 'none';

  function makeButton(value, text) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('data-unit', value);
    b.addEventListener('click', function () {
      unit = value;
      try { localStorage.setItem('darziUnit', unit); } catch (e) {}
      apply();
    });
    bar.appendChild(b);
  }
  makeButton('cm', 'cm');
  makeButton('in', 'inches');
  out.parentElement.insertBefore(bar, out);

  function show(cell, visible) {
    if (cell) cell.style.display = visible ? '' : 'none';
  }

  function apply() {
    var found = false;
    out.querySelectorAll('table').forEach(function (table) {
      var head = table.rows[0];
      if (!head) return;
      var names = Array.prototype.map.call(head.cells, function (c) {
        return c.textContent.trim().toLowerCase();
      });
      var cm = names.indexOf('cm');
      var inch = names.indexOf('inches');
      var err = names.indexOf('typical error');
      if (cm < 0 || inch < 0) return;
      found = true;
      Array.prototype.forEach.call(table.rows, function (row, i) {
        show(row.cells[cm], unit === 'cm');
        show(row.cells[inch], unit === 'in');
        var cell = row.cells[err];
        if (i === 0 || !cell) return;
        if (!cell.dataset.cm) cell.dataset.cm = cell.textContent;
        var text = cell.dataset.cm;
        var n = parseFloat(text.replace(/[^0-9.]/g, ''));
        if (unit === 'in' && !isNaN(n)) text = '± ' + (n / 2.54).toFixed(1) + ' in';
        if (cell.textContent !== text) cell.textContent = text;
      });
    });
    bar.style.display = found ? 'flex' : 'none';
    bar.querySelectorAll('button').forEach(function (b) {
      var on = b.getAttribute('data-unit') === unit;
      b.className = on ? '' : 'ghost';
      b.setAttribute('aria-pressed', on);
    });
  }

  new MutationObserver(apply).observe(out, { childList: true, subtree: true });
  apply();
})();