// Camera settings panel: loads the camera's video settings and writes them back on Apply.
(() => {
  const $ = (id) => document.getElementById(id);
  const statusEl = $('cs-status');
  const form = $('cs-form');
  let loadedProfile = null;

  const say = (t, err = false) => { statusEl.textContent = t; statusEl.classList.toggle('error', err); };
  const num = (id) => Number($(id).value);

  // Dropdown choices. The camera's current value is always added if it is not in the list.
  const CHOICES = {
    bps1: [512, 768, 1024, 1280, 1536, 2048, 2560, 3072, 4096, 5120, 6144],
    bps2: [128, 256, 384, 512, 768, 1024, 1536, 2048],
    fps: Array.from({ length: 20 }, (_, i) => i + 1),
    gop: [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 160, 200, 250, 300],
    grade: [1, 2, 3, 4, 5, 6],
  };
  // [mark, note] per value. ★ best/recommended, ✓ good, ~ ok, ✗ bad for notebook reading.
  const RATE = {
    bps1: (v) => (v < 1024 ? ['✗', 'too low, blurry text'] : v < 2048 ? ['~', 'low, text may blur'] : v < 3072 ? ['✓', 'good'] : v === 3072 ? ['★', 'recommended'] : v === 4096 ? ['★', 'best quality'] : ['~', 'very high, heavy on Wi-Fi']),
    bps2: (v) => (v < 256 ? ['✗', 'too low'] : v < 384 ? ['~', 'low'] : v <= 512 ? ['★', 'recommended for grid'] : v <= 1024 ? ['✓', 'good'] : ['~', 'more than a grid needs']),
    fps: (v) => (v < 5 ? ['✗', 'choppy'] : v < 10 ? ['~', 'slow, fine for a still page'] : v < 15 ? ['✓', 'good, saves Wi-Fi'] : v < 20 ? ['✓', 'smooth'] : ['★', 'smoothest (max)']),
    gop: (v) => (v < 10 ? ['✗', 'wasteful, uses more data'] : v < 20 ? ['✓', 'fast start, more data'] : v === 20 ? ['★', 'recommended, starts in ~1 s'] : v <= 40 ? ['✓', `starts in ~${Math.round(v / 20)}–${Math.round(v / 10)} s`] : v <= 60 ? ['~', 'starts in 2–3 s'] : ['✗', `slow start (~${Math.round(v / 20)} s)`]),
    grade: (v) => ({ 1: ['★', 'best'], 2: ['✓', 'very good'], 3: ['✓', 'good'], 4: ['~', 'ok'], 5: ['✗', 'poor'], 6: ['✗', 'worst'] }[v] || ['~', '']),
  };
  const UNIT = { bps1: 'kbps', bps2: 'kbps', fps: 'fps', gop: 'frames', grade: '' };
  const LABEL = {};
  for (const k of Object.keys(RATE)) {
    LABEL[k] = (v) => {
      const [mark, note] = RATE[k](v);
      return `${v}${UNIT[k] ? ` ${UNIT[k]}` : ''}  ${mark} ${note}`.trim();
    };
  }

  function setChoice(id, kind, value) {
    const sel = $(id);
    const values = [...new Set([...CHOICES[kind], value])].sort((a, b) => a - b);
    sel.textContent = '';
    for (const v of values) {
      const o = document.createElement('option');
      o.value = String(v);
      o.textContent = LABEL[kind](v);
      sel.append(o);
    }
    sel.value = String(value);
  }

  function readStream(n) {
    return { bps: num(`cs-bps${n}`), fps: num(`cs-fps${n}`), gop: num(`cs-gop${n}`), imagegrade: num(`cs-grade${n}`), brmode: Number($(`cs-brmode${n}`).value) };
  }

  function fillStream(n, s) {
    setChoice(`cs-bps${n}`, `bps${n}`, s.bps);
    setChoice(`cs-fps${n}`, 'fps', s.fps);
    setChoice(`cs-gop${n}`, 'gop', s.gop);
    setChoice(`cs-grade${n}`, 'grade', s.imagegrade);
    $(`cs-brmode${n}`).value = String(s.brmode);
    $(`cs-res${n}`).textContent = `${s.width}×${s.height} (fixed)`;
  }

  async function load() {
    $('cs-load').disabled = true;
    say('Reading settings from the camera…');
    const r = await window.api.camera.getVideo();
    $('cs-load').disabled = false;
    if (!r.ok) { say(r.error, true); form.hidden = true; return; }
    const { ip, video, profiles } = r.value;
    $('cs-camera').textContent = `Camera ${ip}`;
    const sel = $('cs-profile');
    sel.textContent = '';
    profiles.forEach((name, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = name; sel.append(o); });
    sel.value = String(video.profile);
    loadedProfile = video.profile;
    fillStream(1, video.stream1);
    fillStream(2, video.stream2);
    form.hidden = false;
    say('Loaded. Change values and click Apply.');
  }

  async function apply() {
    const profile = Number($('cs-profile').value);
    $('cs-apply').disabled = true;
    say('Writing settings to the camera…');
    const r = await window.api.camera.setVideo({ stream1: readStream(1), stream2: readStream(2), profile });
    $('cs-apply').disabled = false;
    if (!r.ok) { say(`Not applied: ${r.error}`, true); return; }
    say('Applied. Reloading from the camera to confirm…');
    await new Promise((res) => setTimeout(res, profile !== loadedProfile ? 4000 : 1500));
    await load();
    say('Applied and confirmed from the camera.');
  }

  $('cs-load').addEventListener('click', load);
  $('cs-apply').addEventListener('click', apply);
  $('cs-preset').addEventListener('click', () => {
    $('cs-bps1').value = '3072'; $('cs-gop1').value = '20'; $('cs-fps1').value = '20'; $('cs-grade1').value = '1'; $('cs-brmode1').value = '1';
    $('cs-gop2').value = '20';
    say('Preset filled in. Click Apply to send it to the camera.');
  });
  document.addEventListener('camera-selected', () => { $('cs-camera').textContent = ''; form.hidden = true; });
})();
