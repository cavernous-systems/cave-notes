// The home page of the website: its layout, and the picture of the app. The words are in home.md; this file has none to edit.
// build.mjs passes in its helpers, so the header, footer and icons match the docs pages.
import MarkdownIt from 'markdown-it';

/** home.md -> "Section/Part" -> its text. Comments are notes to the writer and are left out. */
function readText(raw) {
  const parts = new Map();
  let section = '';
  let key = null;
  for (const line of raw.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const h = /^(#{1,2}) (.+?)\s*$/.exec(line);
    if (h && h[1] === '#') {
      section = h[2];
      key = null;
    } else if (h) {
      key = `${section}/${h[2]}`;
      if (parts.has(key)) throw new Error(`site/home.md: "${h[2]}" is there twice under "${section}"`);
      parts.set(key, []);
    } else if (key) parts.get(key).push(line);
  }
  return new Map([...parts].map(([k, v]) => [k, v.join('\n').trim()]));
}

/** `### Title` cards: an optional `icon: name` line, then paragraphs. */
function readCards(text) {
  return text.split(/^### /m).slice(1).map((c) => {
    const [title, ...rest] = c.split('\n');
    let icon = null;
    const body = rest.filter((l) => {
      const m = /^icon:\s*([\w-]+)\s*$/.exec(l);
      if (m) icon = m[1];
      return !m;
    });
    return { title: title.trim(), icon, paragraphs: body.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) };
  });
}

/** A paragraph that is only a link: [label](address) */
const onlyLink = (p) => /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);

export function homePage({ stamp, head, headerBar, footer, searchDialog, icon, esc, REPO, VERSION, text, link }) {
  const parts = readText(text.replaceAll('{version}', VERSION).replaceAll('{github}', REPO));
  const t = (key) => parts.get(key) ?? '';
  const md = new MarkdownIt({ html: true, linkify: false, typographer: false });
  md.core.ruler.push('site_links', (state) => {
    for (const b of state.tokens) for (const c of b.children ?? []) if (c.type === 'link_open') c.attrSet('href', link(c.attrGet('href')));
  });
  // ==words== are shown in the accent colour
  const accent = (html) => html.replace(/==(.+?)==/g, '<span class="accent">$1</span>');
  const inline = (s) => accent(md.renderInline(s));
  const noLinks = (html) => html.replace(/<\/?a\b[^>]*>/g, ''); // a card that is a link itself cannot hold others
  const plain = (s) => md.renderInline(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  // paragraphs, lists and whatever else Markdown has
  const blocks = (s) => accent(md.render(s)).trim();
  const heading = (s) => (s ? `<h2>${inline(s)}</h2>` : '');
  const buttonIcon = (href) => (href === '#download' || /\/releases/.test(href) ? 'download' : href.startsWith(REPO) ? 'git-branch' : /^https?:/.test(href) ? 'link-2' : 'book-open');
  const button = ([, label, href], main) => `<a class="pill-button${main ? ' suggested' : ''}" href="${esc(link(href))}">${icon(buttonIcon(href), 16)} ${inline(label)}</a>`;
  const cardIcon = (c) => (c.icon ? `<span class="feature-icon">${icon(c.icon, 22)}</span>` : '');

  const feature = (c) => {
    const more = c.paragraphs.map(onlyLink).filter(Boolean).at(-1);
    const body = noLinks(blocks(c.paragraphs.filter((p) => !onlyLink(p)).join('\n\n')));
    const inside = `${cardIcon(c)}<h3>${noLinks(inline(c.title))}</h3><div class="feature-text">${body}</div>`;
    return more ? `<a class="feature card" href="${esc(link(more[2]))}">${inside}<span class="more">${inline(more[1])} ${icon('arrow-right', 14)}</span></a>` : `<div class="feature card">${inside}</div>`;
  };
  // three parts, so that the buttons of cards beside each other line up: the text, the button, and what follows it
  const download = (c, i) => {
    const at = c.paragraphs.findIndex(onlyLink);
    const upTo = at < 0 ? c.paragraphs.length : at;
    const part = (list) => list.map((p) => {
      const b = onlyLink(p);
      if (b) return `<p>${button(b, false)}</p>`;
      return /^small:/i.test(p) ? `<p class="fine">${inline(p.replace(/^small:\s*/i, ''))}</p>` : blocks(p);
    }).join('');
    return `<div class="card download"><div>${cardIcon(c)}<h3>${inline(c.title)}</h3>${part(c.paragraphs.slice(0, upTo))}</div><div>${at < 0 ? '' : button(onlyLink(c.paragraphs[at]), i === 0)}</div><div>${part(c.paragraphs.slice(upTo + 1))}</div></div>`;
  };
  const step = (c) => {
    const to = c.paragraphs.map(onlyLink).find(Boolean);
    const body = c.paragraphs.filter((p) => !onlyLink(p)).map((p) => `<span>${noLinks(inline(p))}</span>`).join('');
    if (!to) throw new Error(`site/home.md: the step "${c.title}" needs a line that is only a link: [any words](the-page.md)`);
    return `<li><a href="${esc(link(to[2]))}"><strong>${noLinks(inline(c.title))}</strong>${body}</a></li>`;
  };

  const buttons = t('Top of the page/Buttons').split('\n').map((l) => onlyLink(l.replace(/^\s*-\s*/, '').trim())).filter(Boolean);
  const features = readCards(t('Features/Cards'));
  const downloads = readCards(t('Download/Cards'));
  const steps = readCards(t('First steps/Cards'));

  // A drawing of the app's window, made of the same parts as the real one (HTML, not a screenshot)
  const row = (depth, ic, name, opts = {}) => `<div class="m-row${opts.current ? ' current' : ''}" style="--d:${depth}">${opts.kids === undefined ? '<span class="m-chev-space"></span>' : `<span class="m-chev${opts.kids ? ' open' : ''}">${icon('chevron-right', 12)}</span>`}${icon(ic, 14)}<span>${name}</span>${opts.dot ? '<span class="m-dot" title="Indicator"></span>' : ''}</div>`;
  const mock = `<div class="mock" role="img" aria-label="The Cave Notes window: a page tree on the left, the page Garden with a table of plants in the middle, and its outline on the right">
  <div class="m-header">
    <span class="m-btns">${icon('arrow-left', 14)}${icon('arrow-right', 14)}</span>
    <span class="m-tabs"><span class="m-tab active">${icon('sprout', 14)}Garden</span><span class="m-tab">${icon('feather', 14)}Writing</span><span class="m-tab">${icon('book-open', 14)}Reading</span></span>
    <span class="m-btns">${icon('clock', 14)}${icon('puzzle', 14)}${icon('menu', 14)}</span>
  </div>
  <div class="m-body">
    <div class="m-side">
      <div class="m-switch"><span class="on">Pages</span><span>Search</span></div>
      <div class="m-new">${icon('plus', 14)}<span>Garden</span><small>14 pages</small></div>
      ${row(0, 'sprout', 'Garden', { kids: true, current: true })}
      ${row(1, 'file-text', 'Tomatoes', { dot: true })}
      ${row(1, 'file-text', 'Beans')}
      ${row(1, 'file-text', 'Herbs', { kids: false })}
      ${row(1, 'file-text', 'Squash')}
      ${row(0, 'calendar', 'Journal', { kids: false })}
      ${row(0, 'map', 'Plans', { kids: false })}
      ${row(0, 'archive', 'Archive', { kids: false })}
      <div class="m-sync"><span style="width:100%"></span><span style="width:62%"></span></div>
    </div>
    <div class="m-page">
      <div class="m-props"><span class="k">children:</span> <span class="v">status: planned</span> <span class="more">+1 more</span></div>
      <div class="m-h1">Garden</div>
      ${t('Picture of the app/First text') ? `<p>${inline(t('Picture of the app/First text'))}</p>` : ''}
      <div class="m-view">
        <div class="m-view-bar"><span class="m-vtab on">${icon('table-2', 13)}Plants</span><span class="m-vtab">${icon('kanban', 13)}Board</span><span class="m-new-btn">${icon('plus', 13)}New</span></div>
        <table>
          <thead><tr><th>Title</th><th>Status</th><th>Planted</th></tr></thead>
          <tbody>
            <tr><td><span class="m-link">Tomatoes</span></td><td><span class="chip green">growing</span></td><td>2026-05-01</td></tr>
            <tr><td><span class="m-link">Beans</span></td><td><span class="chip yellow">seeded</span></td><td>2026-05-12</td></tr>
            <tr><td><span class="m-link">Squash</span></td><td><span class="chip blue">planned</span></td><td></td></tr>
            <tr><td><span class="m-link">Herbs</span></td><td><span class="chip green">growing</span></td><td>2026-04-20</td></tr>
          </tbody>
        </table>
      </div>
      <div class="m-h2">Beds</div>
      ${t('Picture of the app/Second text') ? `<p>${inline(t('Picture of the app/Second text'))}</p>` : ''}
      <div class="m-subbar">${icon('folder-tree', 13)}<span>Tomatoes</span><span>Beans</span><span>Herbs</span><span>Squash</span><span class="dim">bed-plan.png</span></div>
    </div>
    <div class="m-outline">
      <div class="m-switch"><span class="on">Outline</span><span>Links</span></div>
      <div class="m-o l1">Garden</div>
      <div class="m-o l2">Beds</div>
      <div class="m-o l2">Watering</div>
      <div class="m-o l2">Harvest</div>
      <div class="m-count">212 words</div>
    </div>
  </div>
</div>`;

  return `${head({ title: plain(t('Search engines/Page title')) || 'Cave Notes', description: plain(t('Search engines/Description')), depth: 0 })}
<body class="home">
${headerBar({ depth: 0, active: 'home' })}
<main class="view home-view" id="main">
  <section class="hero">
    <div class="hero-text">
      ${t('Top of the page/Small label') ? `<p class="eyebrow">${icon('folder-open', 14)} ${inline(t('Top of the page/Small label'))}</p>` : ''}
      <h1>${inline(t('Top of the page/Main heading')) || 'Cave Notes'}</h1>
      <div class="lead">${blocks(t('Top of the page/Introduction'))}</div>
      <div class="cta">${buttons.map((b, i) => button(b, i === 0)).join('\n        ')}</div>
      ${t('Top of the page/Small print') ? `<p class="fine">${inline(t('Top of the page/Small print'))}</p>` : ''}
    </div>
    ${mock}
  </section>
${t('Your folders/Heading') || t('Your folders/Text') ? `
  <section class="band">
    ${heading(t('Your folders/Heading'))}
    <div class="how">
      <div class="how-files card">
        <div class="how-title">${icon('folder', 16)} ~/Notes</div>
<pre><code><span class="f">Garden.md</span>
<span class="d">Garden/</span>
  <span class="f">Tomatoes.md</span>
  <span class="f">Beans.md</span>
  <span class="o">bed-plan.png</span>
<span class="f">Journal.md</span>
<span class="d">.cave-notes/</span>   <span class="c"># settings only</span></code></pre>
      </div>
      <div class="how-text">
        ${blocks(t('Your folders/Text')).replace(/<p>(<a [^>]*>)((?:(?!<\/?a\b|<\/p>).)*)<\/a><\/p>/g, `<p class="go">$1$2 ${icon('arrow-right', 14)}</a></p>`)}
      </div>
    </div>
  </section>` : ''}
${features.length ? `
  <section class="band">
    ${heading(t('Features/Heading'))}
    <div class="features">${features.map(feature).join('\n      ')}</div>
  </section>` : ''}
${downloads.length ? `
  <section class="band" id="download">
    ${heading(t('Download/Heading'))}
    <div class="downloads">${downloads.map(download).join('\n      ')}</div>
  </section>` : ''}
${steps.length ? `
  <section class="band start">
    ${heading(t('First steps/Heading'))}
    <ol class="steps">${steps.map(step).join('\n      ')}</ol>
  </section>` : ''}
  ${footer(0)}
</main>
${searchDialog(0)}
<script src="assets/site.js?${stamp('site.js')}" defer></script>
</body>
</html>
`;
}
