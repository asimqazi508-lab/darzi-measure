(function () {
  var msg = document.getElementById('msg');
  var stage = document.getElementById('stage');
  if (!msg || !stage) return;

  var style = document.createElement('style');
  style.textContent =
    '.errbox{background:#fdecea;border-left:4px solid var(--bad);border-radius:12px;padding:10px 14px;margin:8px 0;display:none}' +
    '.errbox p{margin:0 0 8px}';
  document.head.appendChild(style);

  var box = document.createElement('div');
  box.className = 'errbox';
  box.setAttribute('role', 'alert');
  var tip = document.createElement('p');
  var again = document.createElement('button');
  again.type = 'button';
  again.className = 'ghost';
  again.textContent = 'Try again';
  box.appendChild(tip);
  box.appendChild(again);
  msg.insertAdjacentElement('afterend', box);

  var GENERIC = 'Check the photo rules above: whole body from head to feet, plain wall, bright light, fitted clothes. Then try again.';

  function tipFor(text) {
    if (/no person|one person/i.test(text)) {
      return 'Only you should be in the photo, with your whole body visible from head to feet.';
    }
    if (/server not reachable/i.test(text)) {
      return 'Could not reach the measuring server. Check your connection and try again.';
    }
    if (/could not open/i.test(text)) {
      return 'That file could not be opened. Please use a JPG or PNG photo.';
    }
    if (/model not ready/i.test(text)) {
      return 'Please wait a moment for the body model to load, then try again.';
    }
    return GENERIC;
  }

  var lastText = '';

  function update() {
    var text = msg.textContent.trim();
    var bad = msg.classList.contains('bad') && text !== '';
    if (!bad) {
      box.style.display = 'none';
      lastText = '';
      return;
    }
    if (text !== lastText) {
      tip.textContent = tipFor(text);
      lastText = text;
    }
    box.style.display = 'block';
  }

  again.addEventListener('click', function () {
    var restart = document.getElementById('restart');
    if (restart && !restart.hidden) {
      restart.click();
    } else {
      msg.textContent = '';
      msg.className = 'msg';
      stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    update();
  });

  setInterval(update, 300);
  update();
})();