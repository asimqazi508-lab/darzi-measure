(function () {
  var h = document.getElementById('h');
  if (!h) return;
  var heightLabel = h.parentElement;
  var row = heightLabel.parentElement;

  function makeLabel(html, minWidth) {
    var l = document.createElement('label');
    l.className = 'f';
    l.style.minWidth = minWidth;
    l.innerHTML = html;
    return l;
  }

  var unitLabel = makeLabel('Height unit<select id="hunit"><option value="cm">cm</option><option value="ftin">feet + inches</option></select>', '140px');
  var ftLabel = makeLabel('Feet<input id="hft" type="number" inputmode="numeric" min="3" max="7" step="1" placeholder="e.g. 5">', '100px');
  var inLabel = makeLabel('Inches<input id="hin" type="number" inputmode="decimal" min="0" max="11.9" step="0.5" placeholder="e.g. 8">', '100px');
  ftLabel.style.display = 'none';
  inLabel.style.display = 'none';

  row.insertBefore(unitLabel, heightLabel.nextSibling);
  row.insertBefore(ftLabel, unitLabel.nextSibling);
  row.insertBefore(inLabel, ftLabel.nextSibling);

  var unit = document.getElementById('hunit');
  var hft = document.getElementById('hft');
  var hin = document.getElementById('hin');

  function fire() {
    h.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function ftinToCm() {
    var ft = parseFloat(hft.value);
    var inch = parseFloat(hin.value);
    if (isNaN(ft) || inch < 0 || inch >= 12) {
      h.value = '';
    } else {
      if (isNaN(inch)) inch = 0;
      h.value = ((ft * 12 + inch) * 2.54).toFixed(1);
    }
    fire();
  }

  function cmToFtin() {
    var cm = parseFloat(h.value);
    if (isNaN(cm)) { hft.value = ''; hin.value = ''; return; }
    var totalIn = cm / 2.54;
    var ft = Math.floor(totalIn / 12);
    hft.value = ft;
    hin.value = (totalIn - ft * 12).toFixed(1);
  }

  unit.addEventListener('change', function () {
    if (unit.value === 'ftin') {
      cmToFtin();
      heightLabel.style.display = 'none';
      ftLabel.style.display = 'flex';
      inLabel.style.display = 'flex';
    } else {
      ftinToCm();
      heightLabel.style.display = 'flex';
      ftLabel.style.display = 'none';
      inLabel.style.display = 'none';
    }
  });

  hft.addEventListener('input', ftinToCm);
  hin.addEventListener('input', ftinToCm);
})();