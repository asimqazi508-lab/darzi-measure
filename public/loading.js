(function () {
  var stage = document.getElementById('stage');
  var msg = document.getElementById('msg');
  var hint = document.getElementById('hint');
  var status = document.getElementById('status');
  if (!stage || !msg || !hint || !status) return;

  var style = document.createElement('style');
  style.textContent =
    '@keyframes dz-spin{to{transform:rotate(360deg)}}' +
    '.msg.busy::before,#status.busy::before{content:"";display:inline-block;width:1em;height:1em;' +
    'border:3px solid var(--line);border-top-color:var(--brand);border-radius:50%;' +
    'animation:dz-spin .8s linear infinite;vertical-align:-.15em;margin-right:8px}' +
    '.stage-spin{position:absolute;top:50%;left:50%;width:56px;height:56px;margin:-28px 0 0 -28px;' +
    'border:6px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;' +
    'animation:dz-spin .8s linear infinite;pointer-events:none;display:none}' +
    '.stage.busy .stage-spin{display:block}' +
    '@media(prefers-reduced-motion:reduce){.stage-spin,.msg.busy::before,#status.busy::before{animation-duration:2.4s}}';
  document.head.appendChild(style);

  var spin = document.createElement('div');
  spin.className = 'stage-spin';
  spin.setAttribute('aria-hidden', 'true');
  stage.appendChild(spin);

  function set(el, cls, on) {
    if (el.classList.contains(cls) !== on) {
      el.classList.toggle(cls, on);
    }
  }

  function update() {
    set(msg, 'busy', /^Calculating/i.test(msg.textContent.trim()));
    set(status, 'busy', /^Loading/i.test(status.textContent.trim()));
    set(stage, 'busy', /^(Taking photos|Measuring)/i.test(hint.textContent.trim()));
  }

  setInterval(update, 250);
  update();
})();