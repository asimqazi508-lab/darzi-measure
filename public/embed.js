(function () {
  var out = document.getElementById('out');
  if (!out || window.parent === window) return;
  // Change this to the real Darzi.com address when the site is live.
  var DARZI_ORIGIN = location.origin;

  var header = document.querySelector('header');
  if (header) header.style.display = 'none';

  var button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Send to Darzi.com';
  button.hidden = true;
  button.style.marginTop = '14px';
  out.insertAdjacentElement('afterend', button);

  button.addEventListener('click', function () {
    var table = out.querySelector('table');
    if (!table) return;
    var list = Array.from(table.rows).slice(1).map(function (row) {
      return { name: row.cells[0].textContent, cm: Number(row.cells[1].textContent), inches: Number(row.cells[2].textContent) };
    });
    window.parent.postMessage({ type: 'darzi-measurements', measurements: list }, DARZI_ORIGIN);
    button.textContent = 'Sent';
  });

  new MutationObserver(function () {
    button.hidden = !out.querySelector('table');
    button.textContent = 'Send to Darzi.com';
  }).observe(out, { childList: true });
})();