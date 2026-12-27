(function () {
  var out = document.getElementById('out');
  var main = document.querySelector('main');
  if (!out || !main) return;
  var names = ['Chest', 'Waist', 'Hip', 'Neck', 'Shoulder', 'Sleeve', 'Arm round', 'Wrist', 'Thigh', 'Above knee', 'Calf', 'Inseam', 'Trouser length', 'Kameez length'];

  function el(tag, props) {
    var e = document.createElement(tag);
    Object.assign(e, props || {});
    return e;
  }

  var toggle = el('button', { type: 'button', className: 'ghost', textContent: 'Custom: type measurements by hand' });
  toggle.setAttribute('aria-expanded', 'false');
  var panel = el('div', { hidden: true });
  var unit = el('select');
  unit.appendChild(el('option', { value: 'cm', textContent: 'cm' }));
  unit.appendChild(el('option', { value: 'in', textContent: 'inches' }));
  var unitLabel = el('label', { className: 'f', textContent: 'Unit' });
  unitLabel.appendChild(unit);
  var grid = el('div', { className: 'row' });
  grid.appendChild(unitLabel);
  var inputs = names.map(function (name) {
    var label = el('label', { className: 'f', textContent: name });
    var input = el('input', { type: 'number', min: '0', step: '0.1', inputMode: 'decimal' });
    label.appendChild(input);
    grid.appendChild(label);
    return input;
  });
  var save = el('button', { type: 'button', textContent: 'Show my measurements' });
  var note = el('p', { className: 'msg' });
  note.setAttribute('aria-live', 'polite');
  panel.append(grid, save, note);

  var wrap = el('div', { className: 'btns' });
  wrap.style.display = 'block';
  wrap.append(toggle, panel);
  main.insertBefore(wrap, out);

  toggle.addEventListener('click', function () {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });

  save.addEventListener('click', function () {
    var rows = [];
    var bad = '';
    inputs.forEach(function (input, i) {
      if (input.value === '') return;
      var cm = Number(input.value) * (unit.value === 'in' ? 2.54 : 1);
      if (!(cm >= 5 && cm <= 250)) { bad = bad || names[i]; return; }
      rows.push([names[i], cm.toFixed(1), (cm / 2.54).toFixed(1)]);
    });
    if (bad || !rows.length) {
      note.textContent = bad ? 'Please check ' + bad + ': it should be 5 to 250 cm.' : 'Please type at least one measurement.';
      note.className = 'msg bad';
      return;
    }
    var table = el('table');
    [['Measurement', 'cm', 'inches']].concat(rows).forEach(function (cells, r) {
      var tr = table.insertRow();
      cells.forEach(function (text) { tr.appendChild(el(r ? 'td' : 'th', { textContent: text })); });
    });
    out.replaceChildren(table);
    note.textContent = 'Done. Your measurements are shown below.';
    note.className = 'msg ok';
  });
})();