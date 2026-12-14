const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let observer;
if ('IntersectionObserver' in window && !reducedMotion.matches) {
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.remove('reveal-pending');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0, rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('[data-reveal]').forEach(revealOnScroll);
  document.addEventListener('focusin', ({ target }) => {
    const section = target.closest('[data-reveal]');
    if (section) {
      section.classList.remove('reveal-pending');
      observer.unobserve(section);
    }
  });
}

export function revealOnScroll(element) {
  if (!observer || reducedMotion.matches) return;
  element.setAttribute('data-reveal', '');
  element.classList.add('reveal-pending');
  observer.observe(element);
}
