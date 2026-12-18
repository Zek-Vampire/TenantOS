function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : '';
}

/**
 * Self-contained offline gallery for the captured screenshots.
 * Uses relative image paths and no external assets or network requests.
 */
export function galleryHtml(manifest) {
  const generated = new Date(manifest.generatedAt);
  const generatedLabel = generated.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const tenants = manifest.tenants || [];
  const themes = manifest.themes || ['light'];
  const viewports = Object.entries(manifest.viewports || {});

  const cards = [];
  for (const page of manifest.pages) {
    for (const viewport of viewports) {
      const [viewportId, viewportMeta] = viewport;
      const file = page[viewportId];
      if (!file) continue;
      const theme = page.theme || 'light';
      const tenant = page.tenant || 'base';
      const caption = `${viewportMeta.label} · ${titleCase(theme)} · ${page.route}`;
      cards.push(`
        <article class="shot${viewportId === 'mobile' ? ' shot--mobile' : ''}" id="shot-${escapeHtml(viewportId)}-${escapeHtml(page.id)}-${escapeHtml(theme)}" data-viewport="${escapeHtml(viewportId)}" data-theme="${escapeHtml(theme)}" data-tenant="${escapeHtml(tenant)}">
          <button type="button" class="shot__preview" data-lightbox data-src="${escapeHtml(file)}" data-title="${escapeHtml(page.name)}" data-caption="${escapeHtml(caption)}" aria-label="Enlarge ${escapeHtml(page.name)} ${escapeHtml(viewportMeta.label)} ${escapeHtml(theme)} screenshot">
            <img src="${escapeHtml(file)}" alt="${escapeHtml(page.name)} on ${escapeHtml(viewportMeta.label.toLowerCase())}, ${escapeHtml(theme)} theme" loading="lazy" />
            <span class="shot__zoom">Click to enlarge</span>
          </button>
          <div class="shot__meta">
            <div class="shot__tags">
              <span class="tag">${escapeHtml(viewportMeta.label)}</span>
              <span class="tag">${escapeHtml(titleCase(theme))}</span>
              <span class="tag">${escapeHtml(titleCase(tenant === 'base' ? 'directory' : tenant))}</span>
            </div>
            <h3>${escapeHtml(page.name)}</h3>
            <code>${escapeHtml(page.route)}</code>
            <p>${escapeHtml(page.description)}</p>
          </div>
        </article>`);
    }
  }

  const filterGroup = (label, group, options) => `
        <div class="filter" role="group" aria-label="Filter by ${escapeHtml(label.toLowerCase())}">
          <span class="filter__label">${escapeHtml(label)}</span>
          <div class="filter__options">
            <button type="button" class="chip" data-filter-group="${escapeHtml(group)}" data-filter-value="all" aria-pressed="true">All</button>
            ${options
              .map(
                (option) =>
                  `<button type="button" class="chip" data-filter-group="${escapeHtml(group)}" data-filter-value="${escapeHtml(option.value)}" aria-pressed="false">${escapeHtml(option.label)}</button>`
              )
              .join('')}
          </div>
        </div>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TenantOS · UI Screenshot Gallery</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f8fafc;
        --surface: #ffffff;
        --bg-subtle: #f1f5f9;
        --border: #e2e8f0;
        --border-strong: #cbd5e1;
        --text: #0f172a;
        --secondary: #475569;
        --muted: #64748b;
        --accent: #4f46e5;
        --accent-hover: #4338ca;
        --accent-soft: #eef2ff;
        --overlay: rgba(15, 23, 42, 0.8);
        --shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
        --shadow-lg: 0 24px 48px -16px rgba(15, 23, 42, 0.22);
        --radius: 10px;
        font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      }
      * { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      [hidden] { display: none !important; }
      body { margin: 0; color: var(--text); background: var(--bg); line-height: 1.5; }
      a { color: var(--accent); }
      button { font: inherit; cursor: pointer; }
      img { display: block; max-width: 100%; }
      .wrap { width: min(1480px, calc(100% - 48px)); margin: 0 auto; }
      .topbar {
        position: sticky; top: 0; z-index: 20;
        display: flex; align-items: center; justify-content: space-between; gap: 16px;
        min-height: 60px; padding: 10px 0; background: rgba(255, 255, 255, 0.92);
        border-bottom: 1px solid var(--border); backdrop-filter: blur(8px);
      }
      .topbar__inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: min(1480px, calc(100% - 48px)); margin: 0 auto; }
      .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--text); }
      .brand__mark { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: #0f172a; color: #fff; }
      .brand__name { font-weight: 700; letter-spacing: -0.02em; }
      .brand__sub { display: block; margin-top: -2px; font-size: 11px; color: var(--muted); font-weight: 500; }
      .topnav { display: flex; align-items: center; gap: 6px; }
      .topnav a { padding: 7px 11px; border-radius: 8px; color: var(--secondary); text-decoration: none; font-size: 13px; font-weight: 600; }
      .topnav a:hover { background: var(--bg-subtle); color: var(--text); }
      .hero { padding: 40px 0 10px; }
      .hero h1 { margin: 0; font-size: clamp(28px, 4vw, 40px); line-height: 1.1; letter-spacing: -0.035em; }
      .hero p { max-width: 720px; margin: 12px 0 0; color: var(--muted); font-size: 14px; }
      .hero__meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
      .pill { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--secondary); font-size: 12px; font-weight: 600; }
      .pill--accent { border-color: #c7d2fe; background: var(--accent-soft); color: var(--accent-hover); }
      .eyebrow { display: block; margin-bottom: 2px; color: var(--muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }
      .filters {
        display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px;
        margin-top: 26px; padding: 14px 16px;
        background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow);
      }
      .filter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .filter__label { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.07em; }
      .filter__options { display: flex; flex-wrap: wrap; gap: 4px; }
      .chip { height: 30px; padding: 0 11px; font-size: 12.5px; font-weight: 600; color: var(--secondary); background: transparent; border: 1px solid transparent; border-radius: 7px; transition: background 150ms ease, color 150ms ease, border-color 150ms ease; }
      .chip:hover { background: var(--bg-subtle); color: var(--text); }
      .chip[aria-pressed='true'] { color: var(--accent-hover); background: var(--accent-soft); border-color: #c7d2fe; }
      .chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .section { padding: 26px 0 8px; }
      .section__head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
      .section__head h2 { margin: 0; font-size: 21px; letter-spacing: -0.02em; }
      .section__count { color: var(--muted); font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 18px; align-items: start; }
      .shot { display: flex; flex-direction: column; min-width: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
      .shot__preview { position: relative; display: block; width: 100%; padding: 0; border: 0; background: var(--bg-subtle); overflow: hidden; }
      .shot__preview img { width: 100%; aspect-ratio: 1440 / 1000; object-fit: cover; object-position: top center; transition: transform 0.25s ease; }
      .shot__preview:hover img { transform: scale(1.015); }
      .shot__zoom { position: absolute; right: 10px; bottom: 10px; padding: 5px 9px; border-radius: 7px; background: rgba(15, 23, 42, 0.86); color: #fff; font-size: 11px; font-weight: 600; opacity: 0; transition: opacity 0.18s ease; }
      .shot__preview:hover .shot__zoom, .shot__preview:focus-visible .shot__zoom { opacity: 1; }
      .shot__meta { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 13px 14px 14px; }
      .shot__tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 3px; }
      .tag { display: inline-flex; align-items: center; height: 19px; padding: 0 6px; border: 1px solid var(--border); border-radius: 5px; background: var(--bg); color: var(--secondary); font-size: 10px; font-weight: 650; letter-spacing: 0.02em; }
      .shot__meta h3 { margin: 0; font-size: 14px; letter-spacing: -0.01em; }
      .shot__meta code { display: inline-block; max-width: 100%; padding: 1px 5px; border-radius: 5px; background: var(--bg); color: var(--secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .shot__meta p { margin: 2px 0 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
      .shot--mobile .shot__preview { width: calc(100% - 36px); max-width: 236px; margin: 18px auto 0; border: 5px solid #18181b; border-radius: 22px; background: #18181b; }
      .shot--mobile .shot__preview img { aspect-ratio: 390 / 844; border-radius: 16px; }
      .shot--mobile .shot__zoom { right: 8px; bottom: 8px; }
      .empty { padding: 48px 20px; text-align: center; color: var(--muted); background: var(--surface); border: 1px dashed var(--border-strong); border-radius: var(--radius); }
      .footer { padding: 32px 0 48px; color: var(--muted); font-size: 12px; }
      .footer code { padding: 2px 6px; border-radius: 5px; background: var(--surface); border: 1px solid var(--border); color: var(--secondary); }
      .lightbox { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 18px; background: var(--overlay); }
      .lightbox[hidden] { display: none; }
      .lightbox__panel { display: flex; flex-direction: column; width: min(1320px, 100%); max-height: calc(100vh - 36px); background: var(--surface); border-radius: 14px; overflow: hidden; box-shadow: 0 32px 80px rgba(0, 0, 0, 0.45); }
      .lightbox__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
      .lightbox__title { margin: 0; font-size: 16px; letter-spacing: -0.015em; }
      .lightbox__caption { margin-top: 2px; color: var(--muted); font-size: 12px; }
      .lightbox__close { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface); color: var(--secondary); font-size: 20px; line-height: 1; flex: none; }
      .lightbox__close:hover { background: var(--bg-subtle); color: var(--text); }
      .lightbox__body { flex: 1; min-height: 0; padding: 14px; overflow: auto; background: var(--bg-subtle); text-align: center; }
      .lightbox__body img { display: inline-block; width: auto; max-width: 100%; height: auto; border-radius: 8px; box-shadow: 0 10px 30px rgba(15, 23, 42, 0.18); }
      .lightbox__foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--border); }
      .lightbox__nav { display: flex; flex-wrap: wrap; gap: 8px; }
      .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--text); font-size: 12.5px; font-weight: 600; text-decoration: none; }
      .btn:hover { background: var(--bg-subtle); }
      .btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .lightbox__counter { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
      @media (max-width: 640px) {
        .wrap, .topbar__inner { width: calc(100% - 28px); }
        .brand__sub { display: none; }
        .topnav a { padding: 6px 8px; font-size: 12px; }
        .hero { padding-top: 26px; }
        .filters { padding: 12px; gap: 12px 18px; }
        .grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
        .lightbox { padding: 8px; }
        .lightbox__panel { max-height: calc(100vh - 16px); border-radius: 12px; }
      }
      @media (prefers-reduced-motion: reduce) {
        html { scroll-behavior: auto; }
        *, *::before, *::after { transition: none !important; }
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar__inner">
        <a class="brand" href="#top">
          <span class="brand__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="32" height="32" fill="none" aria-hidden="true">
              <path d="M16 7.2L25 11.6 16 16 7 11.6 16 7.2z" fill="currentColor" />
              <path d="M7.6 16.4L16 20.6l8.4-4.2" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity=".62" />
              <path d="M7.6 21.2L16 25.4l8.4-4.2" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity=".32" />
            </svg>
          </span>
          <span>
            <span class="brand__name">TenantOS</span>
            <span class="brand__sub">UI Screenshot Gallery</span>
          </span>
        </a>
        <nav class="topnav" aria-label="Gallery sections">
          <a href="#gallery">Screenshots</a>
          <a href="#filters">Filters</a>
        </nav>
      </div>
    </header>

    <main class="wrap" id="top">
      <section class="hero">
        <span class="eyebrow">Visual review</span>
        <h1>TenantOS UI Screenshots</h1>
        <p>Latest captured views of the TenantOS frontend, generated from deterministic mock data. Filter by viewport, theme or workspace, then open any preview to enlarge it. This page uses relative image paths and works directly from disk.</p>
        <div class="hero__meta">
          <span class="pill pill--accent">Generated <time datetime="${escapeHtml(manifest.generatedAt)}">${escapeHtml(generatedLabel)}</time></span>
          <span class="pill">${cards.length} screenshots</span>
          <span class="pill">${manifest.pages.length} views</span>
          ${viewports.map(([, viewport]) => `<span class="pill">${escapeHtml(viewport.label)} ${viewport.width} × ${viewport.height}</span>`).join('')}
          <span class="pill">${themes.length} theme${themes.length === 1 ? '' : 's'}</span>
        </div>
      </section>

      <section class="filters" id="filters" aria-label="Screenshot filters">
        ${filterGroup('Viewport', 'viewport', viewports.map(([value, viewport]) => ({ value, label: viewport.label })))}
        ${filterGroup('Theme', 'theme', themes.map((value) => ({ value, label: titleCase(value) })))}
        ${filterGroup(
          'Workspace',
          'tenant',
          tenants.map((value) => ({ value, label: titleCase(value) }))
        )}
      </section>

      <section class="section" id="gallery" aria-labelledby="gallery-heading">
        <div class="section__head">
          <div>
            <span class="eyebrow">Gallery</span>
            <h2 id="gallery-heading">All screenshots</h2>
          </div>
          <span class="section__count" id="gallery-count">Showing ${cards.length} of ${cards.length}</span>
        </div>
        <div class="grid" id="gallery-grid">${cards.join('')}
        </div>
        <div class="empty" id="gallery-empty" hidden>No screenshots match these filters.</div>
      </section>

      <footer class="footer">
        Regenerate these screenshots with <code>cd frontend &amp;&amp; npm run ui:screenshots</code>. The command builds the app, serves a local preview, captures every route and rewrites this gallery plus <code>manifest.json</code>.
      </footer>
    </main>

    <div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true" aria-labelledby="lightbox-title">
      <div class="lightbox__panel">
        <div class="lightbox__head">
          <div>
            <h2 class="lightbox__title" id="lightbox-title"></h2>
            <div class="lightbox__caption" id="lightbox-caption"></div>
          </div>
          <button type="button" class="lightbox__close" id="lightbox-close" aria-label="Close preview">×</button>
        </div>
        <div class="lightbox__body">
          <img id="lightbox-img" alt="" />
        </div>
        <div class="lightbox__foot">
          <span class="lightbox__counter" id="lightbox-counter"></span>
          <div class="lightbox__nav">
            <button type="button" class="btn" id="lightbox-prev">← Previous</button>
            <button type="button" class="btn" id="lightbox-next">Next →</button>
          </div>
        </div>
      </div>
    </div>

    <script>
      (function () {
        var cards = Array.prototype.slice.call(document.querySelectorAll('.shot'));
        var triggers = Array.prototype.slice.call(document.querySelectorAll('[data-lightbox]'));
        var count = document.getElementById('gallery-count');
        var empty = document.getElementById('gallery-empty');
        var lightbox = document.getElementById('lightbox');
        var img = document.getElementById('lightbox-img');
        var title = document.getElementById('lightbox-title');
        var caption = document.getElementById('lightbox-caption');
        var counter = document.getElementById('lightbox-counter');
        var prev = document.getElementById('lightbox-prev');
        var next = document.getElementById('lightbox-next');
        var closeBtn = document.getElementById('lightbox-close');
        var active = null;
        var lastFocus = null;
        var filters = { viewport: 'all', theme: 'all', tenant: 'all' };

        function visibleTriggers() {
          return triggers.filter(function (trigger) {
            var card = trigger.closest('.shot');
            return card && !card.hidden;
          });
        }

        function applyFilters() {
          var shown = 0;
          cards.forEach(function (card) {
            var visible =
              (filters.viewport === 'all' || card.dataset.viewport === filters.viewport) &&
              (filters.theme === 'all' || card.dataset.theme === filters.theme) &&
              (filters.tenant === 'all' || card.dataset.tenant === filters.tenant);
            card.hidden = !visible;
            if (visible) shown += 1;
          });
          count.textContent = 'Showing ' + shown + ' of ' + cards.length;
          empty.hidden = shown > 0;
          if (active && active.closest('.shot').hidden) close();
        }

        Array.prototype.forEach.call(document.querySelectorAll('[data-filter-group]'), function (button) {
          button.addEventListener('click', function () {
            var group = button.dataset.filterGroup;
            filters[group] = button.dataset.filterValue;
            Array.prototype.forEach.call(
              document.querySelectorAll('[data-filter-group="' + group + '"]'),
              function (other) {
                other.setAttribute('aria-pressed', String(other === button));
              }
            );
            applyFilters();
          });
        });

        function show(trigger) {
          var items = visibleTriggers();
          var index = items.indexOf(trigger);
          if (index < 0) return;
          active = trigger;
          img.src = trigger.dataset.src;
          img.alt = trigger.dataset.title + ' screenshot';
          title.textContent = trigger.dataset.title;
          caption.textContent = trigger.dataset.caption;
          counter.textContent = index + 1 + ' of ' + items.length;
          prev.disabled = items.length < 2;
          next.disabled = items.length < 2;
          lightbox.hidden = false;
          document.body.style.overflow = 'hidden';
          closeBtn.focus();
        }

        function step(direction) {
          if (!active) return;
          var items = visibleTriggers();
          var index = items.indexOf(active);
          if (index < 0 || !items.length) return;
          var target = items[(index + direction + items.length) % items.length];
          if (target) show(target);
        }

        function close() {
          lightbox.hidden = true;
          img.removeAttribute('src');
          active = null;
          document.body.style.overflow = '';
          if (lastFocus && document.body.contains(lastFocus) && !lastFocus.closest('.shot').hidden) {
            lastFocus.focus();
          }
        }

        triggers.forEach(function (trigger) {
          trigger.addEventListener('click', function () {
            lastFocus = trigger;
            show(trigger);
          });
        });

        prev.addEventListener('click', function () { step(-1); });
        next.addEventListener('click', function () { step(1); });
        closeBtn.addEventListener('click', close);
        lightbox.addEventListener('mousedown', function (event) {
          if (event.target === lightbox) close();
        });
        document.addEventListener('keydown', function (event) {
          if (lightbox.hidden) return;
          if (event.key === 'Escape') close();
          if (event.key === 'ArrowLeft') step(-1);
          if (event.key === 'ArrowRight') step(1);
        });
      })();
    </script>
  </body>
</html>
`;
}
