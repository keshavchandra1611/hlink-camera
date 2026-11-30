(async () => {
  const status = document.getElementById('status');
  try {
    status.textContent = (await window.api.ping()) === 'pong' ? 'ready' : 'unexpected reply';
  } catch (err) {
    status.textContent = `error: ${err.message}`;
  }
})();
