// common/utils/sanitize-html.util.ts
//
// Centralized HTML sanitization (§4.6). Two tiers:
//
//   sanitizeRichText()  — article content. Permissive: headings, lists,
//                         images, tables, links. Used by ArticlesService.
//
//   sanitizePlainish() — comments. Strict: basic inline formatting only
//                         (bold, italic, code, links). No block-level
//                         elements, no images, no tables — minimizes the
//                         surface area for stored-XSS via user comments.
//
// Both functions force rel="noopener noreferrer" on <a> tags (tab-nabbing
// mitigation) and reject javascript:/data: URI schemes.

import sanitizeHtml from 'sanitize-html';

// ── Rich text (articles) ──────────────────────────────────────────────

const RICH_TEXT_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'p',
    'br',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'del',
    'ins',
    'mark',
    'small',
    'sub',
    'sup',
    'abbr',
    'cite',
    'q',
    'time',
    'ul',
    'ol',
    'li',
    'a',
    'blockquote',
    'pre',
    'code',
    'span',
    'div',
    'img',
    'figure',
    'figcaption',
    'hr',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'caption',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
    abbr: ['title'],
    time: ['datetime'],
    '*': ['class'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: {
    img: ['http', 'https'],
  },
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }, true),
  },
  disallowedTagsMode: 'discard',
};

export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, RICH_TEXT_OPTIONS);
}

// ── Plainish text (comments) ──────────────────────────────────────────

const PLAINISH_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'del',
    'mark',
    'code',
    'a',
    'span',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }, true),
  },
  disallowedTagsMode: 'discard',
};

export function sanitizePlainish(text: string): string {
  return sanitizeHtml(text, PLAINISH_OPTIONS).trim();
}
