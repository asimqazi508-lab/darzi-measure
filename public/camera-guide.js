(function () {
  var stage = document.getElementById('stage');
  var video = document.getElementById('video');
  var stFront = document.getElementById('st-front');
  var stSide = document.getElementById('st-side');
  var stRes = document.getElementById('st-res');
  if (!stage || !video || !stFront || !stSide || !stRes) return;

  var style = document.createElement('style');
  style.textContent =
    '.stepinfo{background:var(--tint);border-radius:12px;padding:10px 14px;margin:0 0 12px;font-weight:600}' +
    '.guide{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:.6}' +
    '.guide *{fill:none;stroke:#fff;stroke-width:3;stroke-dasharray:8 6;stroke-linecap:round}';
  document.head.appendChild(style);

  var info = document.createElement('div');
  info.className = 'stepinfo';
  info.setAttribute('aria-live', 'polite');
  stage.parentElement.insertBefore(info, stage);

  var guide = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  guide.setAttribute('class', 'guide');
  guide.setAttribute('viewBox', '0 0 400 300');
  guide.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  guide.setAttribute('aria-hidden', 'true');
  video.insertAdjacentElement('afterend', guide);

  var FRONT =
    '<circle cx="200" cy="38" r="16"/>' +
    '<path d="M168 70 L232 70 M175 70 L182 150 M225 70 L218 150 M182 150 L218 150 ' +
    'M168 70 L135 160 M232 70 L265 160 M188 150 L176 278 M212 150 L224 278 ' +
    'M166 278 L186 278 M214 278 L234 278"/>';
  var SIDE =
    '<circle cx="200" cy="38" r="16"/>' +
    '<path d="M192 68 L190 150 M210 68 L212 150 M200 72 L202 160 ' +
    'M196 150 L198 278 M206 150 L208 278"/>';

  var TEXT = {
    idle: 'Enter your height and weight, then press Start.',
    front: 'Step 1 of 2 - Front photo: face the camera, feet a little apart, arms about 20 degrees away from your body.',
    side: 'Step 2 of 2 - Side photo: turn fully 90 degrees to your left, arms straight down.',
    res: 'Step 3 - Results: your measurements are below.'
  };

  var lastView = '';

  function update() {
    var live = !!video.srcObject;
    var resNow = stRes.className.indexOf('now') !== -1;
    var sideNow = stSide.className.indexOf('now') !== -1;
    var view = sideNow ? 'side' : 'front';

    guide.style.display = live && !resNow ? 'block' : 'none';
    if (view !== lastView) {
      guide.innerHTML = view === 'side' ? SIDE : FRONT;
      lastView = view;
    }

    var key = resNow ? 'res' : live ? view : 'idle';
    if (info.textContent !== TEXT[key]) info.textContent = TEXT[key];
  }

  setInterval(update, 300);
  update();
})();