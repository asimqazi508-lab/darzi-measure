(function () {
  var startBtn = document.getElementById('start');
  var h = document.getElementById('h');
  var w = document.getElementById('w');
  var formmsg = document.getElementById('formmsg');
  if (!startBtn || !h || !w || !formmsg) return;

  var style = document.createElement('style');
  style.textContent = 'input.field-bad{border-color:var(--bad)!important;background:#fdecea}';
  document.head.appendChild(style);

  function heightBox() {
    var unit = document.getElementById('hunit');
    var ft = document.getElementById('hft');
    return unit && unit.value === 'ftin' && ft ? ft : h;
  }

  function clearMarks() {
    ['h', 'w', 'hft', 'hin'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.classList.remove('field-bad');
        el.removeAttribute('aria-invalid');
      }
    });
  }

  function check() {
    var hv = h.value.trim();
    var wv = w.value.trim();
    var hn = Number(hv);
    var wn = Number(wv);
    if (hv === '') {
      return { box: heightBox(), text: 'Please enter your height. In feet mode, inches go from 0 to 11.' };
    }
    if (!(hn >= 100 && hn <= 230)) {
      return { box: heightBox(), text: 'Height should be between 100 cm and 230 cm (about 3 ft 3 in to 7 ft 6 in).' };
    }
    if (wv === '') {
      return { box: w, text: 'Please enter your weight.' };
    }
    if (!(wn >= 25 && wn <= 250)) {
      return { box: w, text: 'Weight should be between 25 kg and 250 kg.' };
    }
    return null;
  }

  startBtn.addEventListener('click', function () {
    setTimeout(function () {
      clearMarks();
      var problem = check();
      if (!problem) return;
      problem.box.classList.add('field-bad');
      problem.box.setAttribute('aria-invalid', 'true');
      formmsg.textContent = problem.text;
      formmsg.className = 'msg bad';
      problem.box.focus();
    }, 0);
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('field-bad')) {
      clearMarks();
      formmsg.textContent = '';
      formmsg.className = 'msg';
    }
  });
})();