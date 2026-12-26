(function () {
  var out = document.getElementById('out');
  if (!out) return;

  var bar = document.createElement('div');
  bar.className = 'btns';
  bar.style.display = 'none';
  var note = document.createElement('p');
  note.className = 'msg';
  note.setAttribute('aria-live', 'polite');

  function button(text, css, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = css;
    b.textContent = text;
    b.addEventListener('click', action);
    bar.appendChild(b);
  }

  function say(text, kind) {
    note.textContent = text;
    note.className = 'msg ' + kind;
  }

  function mainTable() {
    var table = out.querySelector('table');
    return table && table.rows.length > 1 ? table : null;
  }

  function summary() {
    var table = mainTable();
    if (!table) return '';
    var heads = Array.from(table.rows[0].cells).map(function (c) { return c.textContent.trim(); });
    var cm = heads.indexOf('cm');
    var inch = heads.indexOf('inches');
    var lines = ['Darzi.com measurements'];
    var height = document.getElementById('h');
    var weight = document.getElementById('w');
    if (height && height.value) lines.push('Height: ' + height.value + ' cm');
    if (weight && weight.value) lines.push('Weight: ' + weight.value + ' kg');
    lines.push('');
    Array.from(table.rows).slice(1).forEach(function (row) {
      lines.push(row.cells[0].textContent + ': ' + row.cells[cm].textContent + ' cm (' + row.cells[inch].textContent + ' in)');
    });
    return lines.join('\n');
  }

  button('Copy measurements', '', function () {
    var text = summary();
    if (!navigator.clipboard) { say('Copy is not available in this browser.', 'bad'); return; }
    navigator.clipboard.writeText(text).then(
      function () { say('Copied. You can paste it in any chat.', 'ok'); },
      function () { say('Could not copy. Please try again.', 'bad'); }
    );
  });

  button('Share with tailor', 'ghost', function () {
    var text = summary();
    if (navigator.share) {
      navigator.share({ title: 'My measurements', text: text }).catch(function () {});
    } else {
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    }
  });

  out.insertAdjacentElement('afterend', bar);
  bar.insertAdjacentElement('afterend', note);

  function update() {
    var table = mainTable();
    bar.style.display = table ? 'flex' : 'none';
    say('', '');
  }

  new MutationObserver(update).observe(out, { childList: true });
  update();
})();