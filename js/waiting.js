// Says so when a page does not open. A browser that is too old for the other scripts, or that never gets them,
// still has to understand this one, so it is not a module and keeps to the oldest form of the language.
(function () {
  var WAIT_MS = 15000;

  function explain() {
    var waiting = document.querySelector('.waiting');
    if (!waiting) return;
    var help = document.createElement('p');
    var button = document.createElement('button');
    waiting.textContent = 'This page has not opened. Check your internet connection, then press \u201cTry again\u201d.';
    waiting.className = 'lead';
    waiting.setAttribute('role', 'alert');
    help.textContent = 'If that does not help, use a newer computer or tablet.';
    button.type = 'button';
    button.className = 'button primary';
    button.textContent = 'Try again';
    button.onclick = function () { location.reload(); };
    waiting.parentNode.appendChild(help);
    waiting.parentNode.appendChild(button);
  }

  // Only scripts matter here. The page can be used without its pictures.
  window.addEventListener('error', function (event) {
    if (event.target === window || event.target.tagName === 'SCRIPT') explain();
  }, true);
  setTimeout(explain, WAIT_MS);
})();
