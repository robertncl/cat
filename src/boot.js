// Starts the app, and says so on the page if it cannot start.
import('./main.js').catch((err) => {
  console.error(err);
  const webgl = document.createElement('canvas').getContext('webgl2');
  const el = document.getElementById('error');
  el.textContent = webgl
    ? 'The cat could not be loaded. Check your internet connection and reload the page.'
    : 'The cat needs WebGL 2, which is turned off or not supported in this browser.';
  el.hidden = false;
});
