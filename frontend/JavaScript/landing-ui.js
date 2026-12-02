// Interações visuais da landing (menu mobile). Não depende do landing.js.
(function () {
  const btn = document.getElementById('nav-toggle');
  const menu = document.getElementById('nav-menu');
  if (!btn || !menu) return;

  function setOpen(open) {
    menu.classList.toggle('open', open);
    btn.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
  }

  btn.addEventListener('click', () => setOpen(!menu.classList.contains('open')));
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('resize', () => { if (window.innerWidth > 900) setOpen(false); });

  // Esconde a barra fixa de CTA quando um modal está aberto
  const cta = document.getElementById('mobile-cta');
  if (cta) {
    const onScroll = () => cta.classList.toggle('show', window.scrollY > 520);
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    const check = () => {
      const open = document.querySelector('.modal-overlay.open, .modal-overlay.active, .ai-loading-overlay.active');
      cta.style.display = open ? 'none' : '';
    };
    new MutationObserver(check).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  }
})();
