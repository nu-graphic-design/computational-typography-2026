// Hide the fixed header when scrolling down, show it again when scrolling up.
(function () {
  var header = document.querySelector(".site-header");
  if (!header) return;
  var lastY = window.pageYOffset;
  var ticking = false;

  function update() {
    var y = Math.max(window.pageYOffset, 0);
    var h = header.offsetHeight;
    if (y > lastY && y > h) {
      header.classList.add("is-hidden");
    } else if (y < lastY || y <= h) {
      header.classList.remove("is-hidden");
    }
    lastY = y;
    ticking = false;
  }

  window.addEventListener("scroll", function () {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  }, { passive: true });
})();
