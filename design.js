(() => {
  "use strict";
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const progress = document.querySelector(".bar");
  let ticking = false;
  const updateProgress = () => {
    if (!progress) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    progress.style.transform = "scaleX(" + ratio + ")";
    ticking = false;
  };
  window.addEventListener("scroll", () => {
    if (!ticking) {
      window.requestAnimationFrame(updateProgress);
      ticking = true;
    }
  }, {passive:true});
  updateProgress();

  if (reduced || !("IntersectionObserver" in window)) return;
  const targets = document.querySelectorAll(
    "main > section, .stat, .fixture, .feature-card, .player, .next-match-card, .about-img"
  );
  const observer = new IntersectionObserver((entries, currentObserver) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      currentObserver.unobserve(entry.target);
    });
  }, {root:null,rootMargin:"0px 0px -7% 0px",threshold:0.08});
  targets.forEach((element,index) => {
    element.classList.add("design-reveal");
    if (element.matches(".stat,.fixture,.feature-card,.player")) {
      element.style.transitionDelay = Math.min(index % 5, 4) * 55 + "ms";
    }
    observer.observe(element);
  });
})();