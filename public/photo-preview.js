(() => {
  const shotsEl = document.getElementById('shots');
  const msgEl = document.getElementById('msg');
  if (!shotsEl) return;
  const slots = [{ inputId: 'upFront', label: 'Front' }, { inputId: 'upSide', label: 'Side' }];
  const state = new Map();
  const clearSlot = (id) => {
    const prev = state.get(id);
    if (prev?.url) URL.revokeObjectURL(prev.url);
    state.delete(id);
    const input = document.getElementById(id);
    if (input) input.value = '';
    render();
    if (msgEl) { msgEl.textContent = 'Photo removed. Please upload it again.'; msgEl.className = 'msg'; }
  };
  const render = () => {
    shotsEl.querySelectorAll('[data-preview-slot]').forEach((el) => el.remove());
    for (const { inputId, label } of slots) {
      const item = state.get(inputId);
      if (!item) continue;
      const card = document.createElement('div');
      card.dataset.previewSlot = inputId;
      card.style.cssText = 'display:flex;flex-direction:column;gap:6px;align-items:center;';
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = `${label} preview`;
      img.style.cssText = 'width:120px;height:160px;object-fit:cover;border-radius:10px;background:#0b2a30;';
      const cap = document.createElement('span');
      cap.textContent = `${label} (${item.count})`;
      cap.style.cssText = 'font-size:12px;font-weight:600;';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost';
      btn.textContent = 'Retake';
      btn.addEventListener('click', () => { clearSlot(inputId); document.dispatchEvent(new CustomEvent('retake', { detail: label.toLowerCase() })); document.getElementById(inputId).click(); });
      card.append(img, cap, btn);
      shotsEl.appendChild(card);
    }
  };
  for (const { inputId, label } of slots) {
    const input = document.getElementById(inputId);
    if (!input) continue;
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      const prev = state.get(inputId);
      if (prev?.url) URL.revokeObjectURL(prev.url);
      state.set(inputId, { url: URL.createObjectURL(files[0]), count: files.length, label });
      render();
    });
  }
})();
