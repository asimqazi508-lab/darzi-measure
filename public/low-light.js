(function () {
  var stage = document.getElementById('stage');
  var video = document.getElementById('video');
  if (!stage || !video) return;

  var warn = document.createElement('p');
  warn.className = 'msg bad';
  warn.setAttribute('role', 'alert');
  warn.hidden = true;
  stage.parentElement.insertBefore(warn, stage);

  var canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  var ctx = canvas.getContext('2d', { willReadFrequently: true });

  function brightness(source) {
    ctx.drawImage(source, 0, 0, 32, 32);
    var data = ctx.getImageData(0, 0, 32, 32).data;
    var sum = 0;
    for (var i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return sum / (data.length / 4);
  }

  function show(dark) {
    warn.textContent = dark ? 'The picture looks too dark. Turn on more light or face a window.' : '';
    warn.hidden = !dark;
  }

  var wasLive = false;
  setInterval(function () {
    var live = !!video.srcObject && video.readyState >= 2;
    if (live) show(brightness(video) < 60);
    else if (wasLive) show(false);
    wasLive = live;
  }, 1000);

  ['upFront', 'upSide'].forEach(function (id) {
    var input = document.getElementById(id);
    if (!input) return;
    input.addEventListener('change', function () {
      var file = input.files[0];
      if (!file) return;
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        show(brightness(img) < 60);
        URL.revokeObjectURL(url);
      };
      img.src = url;
    });
  });
})();