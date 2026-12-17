// Helpers for the Insights section: Markdown articles, video links, slugs.
const MarkdownIt = require('markdown-it');

// Raw HTML is switched off, so article text can never inject scripts.
const md = new MarkdownIt({ html: false, linkify: true, typographer: true, breaks: true });

// Links in articles open in a new tab, safely.
const defaultLink = md.renderer.rules.link_open || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('target', '_blank');
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  return defaultLink(tokens, idx, options, env, self);
};

function renderMarkdown(text) {
  return md.render(text || '');
}

function slugify(text) {
  const base = String(text || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'item';
}

// Finds a free slug in a table by adding -2, -3 … when needed.
async function uniqueSlug(db, table, text, exceptId) {
  const base = slugify(text);
  let slug = base;
  for (let n = 2; ; n++) {
    const hit = await db.one(`SELECT id FROM ${table} WHERE slug = $1 AND ($2::int IS NULL OR id <> $2)`, [slug, exceptId || null]);
    if (!hit) return slug;
    slug = `${base}-${n}`;
  }
}

// Accepts YouTube or Vimeo links in their common shapes.
function parseVideo(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') {
    const key = u.pathname.slice(1).split('/')[0];
    return /^[\w-]{6,20}$/.test(key) ? { provider: 'youtube', key } : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let key = u.searchParams.get('v');
    if (!key) {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{6,20})/);
      key = m && m[1];
    }
    return key && /^[\w-]{6,20}$/.test(key) ? { provider: 'youtube', key } : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = u.pathname.match(/(\d{5,12})/);
    return m ? { provider: 'vimeo', key: m[1] } : null;
  }
  return null;
}

function embedUrl(video) {
  return video.provider === 'youtube'
    ? `https://www.youtube-nocookie.com/embed/${video.video_key}`
    : `https://player.vimeo.com/video/${video.video_key}`;
}

function thumbUrl(video) {
  return video.provider === 'youtube' ? `https://i.ytimg.com/vi/${video.video_key}/hqdefault.jpg` : null;
}

// Only https image links are allowed as article covers.
function safeImageUrl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
}

function readingMinutes(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

// A competition takes entries when it is open and today is within its dates.
function isAcceptingEntries(c, today = new Date()) {
  if (!c || c.status !== 'open') return false;
  const d = today.toISOString().slice(0, 10);
  const iso = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x).slice(0, 10));
  if (c.opens_on && iso(c.opens_on) > d) return false;
  if (c.closes_on && iso(c.closes_on) < d) return false;
  return true;
}

// Who can read an article: 'open', 'signin' (needs a free account) or 'premium'.
function articleAccess(post, user) {
  if (!post || post.access === 'free' || !post.access) return 'open';
  if (user && user.role === 'admin') return 'open';
  if (post.access === 'members') return user ? 'open' : 'signin';
  return user && user.isPremium ? 'open' : 'premium';
}

// The first few paragraphs of an article, shown before the paywall.
function previewMarkdown(text, minWords = 90) {
  const blocks = String(text || '').split(/\n\s*\n/).filter((b) => b.trim());
  // Never show more than about 40% of the article, and at most three paragraphs.
  const maxBlocks = Math.max(1, Math.min(3, Math.floor(blocks.length * 0.4)));
  const out = [];
  let words = 0;
  for (const b of blocks) {
    out.push(b);
    words += b.split(/\s+/).filter(Boolean).length;
    if (words >= minWords || out.length >= maxBlocks) break;
  }
  return out.join('\n\n');
}

module.exports = {
  articleAccess, previewMarkdown, renderMarkdown, slugify, uniqueSlug, parseVideo, embedUrl, thumbUrl, safeImageUrl, readingMinutes, isAcceptingEntries };
