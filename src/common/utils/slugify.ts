// common/utils/slugify.ts
//
// Locale-independent slug generation for Category and Tag (plan §5.2: slugs
// are used in URLs so they stay stable across languages — one canonical slug
// per row regardless of viewing language). Transforms a translation name into
// a URL-safe slug: lowercased, ASCII-folded (é→e), non-alphanumeric runs
// collapsed to single hyphens, trimmed. Arabic text maps through a compact
// transliteration table so a pure-AR category still produces a usable slug.
//
// Uniqueness lives in ensureUniqueSlug(): the "base, base-2, base-3 …" retry
// loop for the rare collision. It is async because only the caller (categories
// service) can ask the DB whether a candidate is taken — the `isTaken`
// predicate abstracts that away. Explicitly-supplied slugs are deliberately
// NOT uniquified here; the caller rejects those with a 409 instead.

const ARABIC_TO_LATIN: Record<string, string> = {
  أ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
  ة: 'h',
  ى: 'a',
  آ: 'a',
  إ: 'e',
  ا: 'a',
  ئ: 'i',
  ؤ: 'w',
  ء: 'a',
};

export function slugify(input: string): string {
  const transliterated = input
    .trim()
    .toLowerCase()
    .split('')
    .map((char) => ARABIC_TO_LATIN[char] ?? char)
    .join('');

  return (
    transliterated
      // ASCII-fold (NFKD then strip combining marks) so é→e, ñ→n, etc.
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      // Anything non-alphanumeric becomes a separator; collapse + trim it.
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
}

/**
 * Uniqueness retry for auto-generated slugs: return `base` if it is free,
 * otherwise `base-2`, `base-3`, … up to the first candidate the caller's
 * `isTaken` predicate reports as unused. Only a collision-free candidate is
 * returned; if the suffix space is exhausted (a pathological collision set)
 * it throws rather than loop forever.
 */
export async function ensureUniqueSlug(
  base: string,
  isTaken: (candidate: string) => Promise<boolean>,
  maxAttempts = 1000,
): Promise<string> {
  if (!(await isTaken(base))) {
    return base;
  }
  for (let suffix = 2; suffix <= maxAttempts; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!(await isTaken(candidate))) {
      return candidate;
    }
  }
  throw new Error(`Could not generate a unique slug from '${base}'`);
}
