(function () {
  var d = document, top = d.querySelector('.top');

  // hairline under the header once scrolled
  function onScroll() { if (top) top.classList.toggle('on', window.scrollY > 4); }
  onScroll(); addEventListener('scroll', onScroll, { passive: true });

  // phone menu
  var mb = d.querySelector('.menu-btn');
  if (mb) {
    mb.addEventListener('click', function () {
      var open = d.documentElement.classList.toggle('menu-open');
      mb.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    d.querySelectorAll('.nav a').forEach(function (a) {
      a.addEventListener('click', function () { d.documentElement.classList.remove('menu-open'); });
    });
  }

  // demo film: poster until the first tap, then the real player
  d.querySelectorAll('.film').forEach(function (film) {
    var v = film.querySelector('video'), b = film.querySelector('.film-play');
    if (!v || !b) return;
    b.addEventListener('click', function () {
      film.classList.add('playing'); v.controls = true;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
    });
  });

  // lead forms → /api/leads
  d.querySelectorAll('form.lead').forEach(function (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var phone = (form.phone.value || '').replace(/[\s-]/g, '');
      var ok = /^1[3-9]\d{9}$/.test(phone) || /^0\d{9,11}$/.test(phone);
      var err = form.querySelector('.lead-err');
      form.classList.toggle('error', !ok);
      if (!ok) { err.textContent = '请输入正确的手机号'; form.phone.focus(); return; }
      var btn = form.querySelector('button'); btn.disabled = true;
      fetch('https://siyue.ai/api/leads', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phone, hp: form.hp.value || '' })
      }).then(function (r) {
        if (r.ok) { form.classList.remove('error'); form.classList.add('done'); }
        else { throw new Error('bad'); }
      }).catch(function () {
        err.textContent = '没提交成功，请再点一次'; form.classList.add('error'); btn.disabled = false;
      });
    });
  });
})();
