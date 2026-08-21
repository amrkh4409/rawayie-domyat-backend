// prisma/seed.ts
//
// Development seed: a handful of categories + tags (AR/EN) plus users across
// the role ladder, articles covering every status — DRAFT, PENDING_REVIEW,
// PUBLISHED and REJECTED — and comments exercising the full status matrix
// (PENDING, APPROVED, REJECTED, SPAM), a 4-level reply thread to validate
// recursive tree-building, a soft-deleted parent with a live reply to
// exercise the placeholder-rendering logic, a handful of bookmarks across
// users/articles, and one notification of each type (ARTICLE_PUBLISHED,
// COMMENT_REPLY, COMMENT_MODERATED) with a mix of read/unread for
// ordering/filtering tests.
//
// Idempotent — every upsert is keyed on a unique natural key (slug for
// taxonomy/articles, email for users, fixed id for comments), so re-running
// `npx prisma db seed` (or running it after `prisma migrate reset`) converges
// instead of duplicating. Existing user accounts are never overwritten
// (update: {}), so a password set manually survives a re-seed; new ones get
// DEV_PASSWORD below.
//
// Mirrors the runtime client setup in src/prisma/prisma.service.ts (Prisma 7
// requires a driver adapter): PrismaPg over the pooled DATABASE_URL. The
// `seed` command is wired in prisma.config.ts.

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import {
  ArticleStatus,
  CommentStatus,
  Locale,
  NotificationType,
  PrismaClient,
  Role,
} from 'generated/prisma/client';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set - check your .env file');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

type TranslationSeed = {
  locale: Locale;
  name: string;
  description?: string;
};

type CategorySeed = {
  slug: string;
  parentSlug?: string;
  order?: number;
  translations: TranslationSeed[];
};

type TagSeed = {
  slug: string;
  translations: Array<{ locale: Locale; name: string }>;
};

// "Tourism > Beaches" exercises the nested hierarchy (parentId self-relation);
// the rest are the flat categories the plan calls out.
const CATEGORY_SEEDS: CategorySeed[] = [
  {
    slug: 'tourism',
    translations: [
      {
        locale: Locale.EN,
        name: 'Tourism',
        description:
          'Places to visit, attractions and trips across the region.',
      },
      {
        locale: Locale.AR,
        name: 'السياحة',
        description: 'أماكن للزيارة والمعالم والرحلات في المنطقة.',
      },
    ],
  },
  {
    slug: 'history',
    translations: [
      {
        locale: Locale.EN,
        name: 'History',
        description: 'Historic sites, museums and heritage stories.',
      },
      {
        locale: Locale.AR,
        name: 'التاريخ',
        description: 'المواقع التاريخية والمتاحف وقصص التراث.',
      },
    ],
  },
  {
    slug: 'local-business',
    translations: [
      {
        locale: Locale.EN,
        name: 'Local Business',
        description: 'Shops, restaurants and services run by locals.',
      },
      {
        locale: Locale.AR,
        name: 'أعمال محلية',
        description: 'محلات ومطاعم وخدمات يديرها السكان المحليون.',
      },
    ],
  },
  {
    slug: 'beaches',
    parentSlug: 'tourism',
    translations: [
      {
        locale: Locale.EN,
        name: 'Beaches',
        description: 'Coastal spots and seaside activities.',
      },
      {
        locale: Locale.AR,
        name: 'الشواطئ',
        description: 'الأماكن الساحلية وأنشطة البحر.',
      },
    ],
  },
];

const TAG_SEEDS: TagSeed[] = [
  {
    slug: 'family-friendly',
    translations: [
      { locale: Locale.EN, name: 'Family-friendly' },
      { locale: Locale.AR, name: 'مناسب للعائلات' },
    ],
  },
  {
    slug: 'budget',
    translations: [
      { locale: Locale.EN, name: 'Budget' },
      { locale: Locale.AR, name: 'اقتصادي' },
    ],
  },
  {
    slug: 'adventure',
    translations: [
      { locale: Locale.EN, name: 'Adventure' },
      { locale: Locale.AR, name: 'مغامرة' },
    ],
  },
];

// Dev password for every seeded account — login-able in a local/staging
// environment, hash verified against argon2id (matching auth/password.service).
const DEV_PASSWORD = 'Rawayie@123';

type UserSeed = {
  email: string;
  name: string;
  role: Role;
};

// One account per role so guard/role tests have a ready actor for each level.
const USER_SEEDS: UserSeed[] = [
  {
    email: 'samir.author@rawayie.test',
    name: 'Samir Al-Rashid',
    role: Role.AUTHOR,
  },
  { email: 'lina.editor@rawayie.test', name: 'Lina Haddad', role: Role.EDITOR },
  { email: 'omar.admin@rawayie.test', name: 'Omar Farouk', role: Role.ADMIN },
  {
    email: 'maha.superadmin@rawayie.test',
    name: 'Maha Nassar',
    role: Role.SUPER_ADMIN,
  },
  { email: 'noor.reader@rawayie.test', name: 'Noor Salibi', role: Role.USER },
];

type ArticleSeed = {
  slug: string;
  authorEmail: string;
  categorySlug?: string;
  tagSlugs?: string[];
  status: ArticleStatus;
  isFeatured?: boolean;
  viewCount?: number;
  publishedAt?: Date;
  translations: ArticleTranslationSeed[];
};

type ArticleTranslationSeed = {
  locale: Locale;
  title: string;
  excerpt: string;
  content: string;
  readingTimeMinutes?: number;
};

// Fixture matrix:
//  - every status appears (DRAFT, PENDING_REVIEW, PUBLISHED, REJECTED);
//  - the PUBLISHED set is the fallback fixture: `old-city-guide` is EN-only
//    (an ?locale=ar request must fall back to EN), `seaside-restaurants` is
//    AR-only (an ?locale=en request falls back to AR), the others are complete;
//  - drafts/pending/rejected are invisible to the public feed — handy for
//    proving list()/findBySlug() never leak non-PUBLISHED rows.
const ARTICLE_SEEDS: ArticleSeed[] = [
  {
    slug: 'planning-the-coastal-trail',
    authorEmail: 'samir.author@rawayie.test',
    categorySlug: 'beaches',
    tagSlugs: ['adventure'],
    status: ArticleStatus.DRAFT,
    translations: [
      {
        locale: Locale.EN,
        title: 'Planning the Coastal Trail',
        excerpt: 'Scouting routes for the long coastal walk.',
        content:
          '<p>A <strong>draft</strong> article about the coastal trail. It must never appear in the public feed.</p>',
        readingTimeMinutes: 3,
      },
    ],
  },
  {
    slug: 'first-draft-heritage-houses',
    authorEmail: 'lina.editor@rawayie.test',
    categorySlug: 'history',
    status: ArticleStatus.DRAFT,
    translations: [
      {
        locale: Locale.AR,
        title: 'مسودة أولى: البيوت التراثية',
        excerpt: 'ملاحظات أولية حول البيوت التراثية القديمة.',
        content:
          '<p>مقال <strong>مسودة</strong> عن البيوت التراثية في المنطقة.</p>',
      },
    ],
  },
  {
    slug: 'heritage-walk-pending-review',
    authorEmail: 'samir.author@rawayie.test',
    categorySlug: 'history',
    tagSlugs: ['family-friendly'],
    status: ArticleStatus.PENDING_REVIEW,
    translations: [
      {
        locale: Locale.EN,
        title: 'The Heritage Walk: A Self-Guided Route',
        excerpt: 'A proposed walking route through the old quarter.',
        content:
          '<p>This article is <strong>pending review</strong> — visible only to the author and editors.</p>',
        readingTimeMinutes: 6,
      },
      {
        locale: Locale.AR,
        title: 'جولة التراث: مسار ذاتي التوجيه',
        excerpt: 'مسار مقترح للمشي عبر الحي القديم.',
        content:
          '<p>هذا المقال <strong>قيد المراجعة</strong> — مرئي فقط للمؤلف والمحررين.</p>',
      },
    ],
  },
  {
    slug: 'local-cuisine-pending-review',
    authorEmail: 'lina.editor@rawayie.test',
    categorySlug: 'local-business',
    status: ArticleStatus.PENDING_REVIEW,
    translations: [
      {
        locale: Locale.EN,
        title: 'Local Cuisine, Reviewed',
        excerpt: 'A roundup of neighbourhood kitchens awaiting approval.',
        content:
          '<p>A <strong>pending</strong> roundup of local restaurants.</p>',
      },
    ],
  },
  {
    slug: 'beach-guide-published',
    authorEmail: 'samir.author@rawayie.test',
    categorySlug: 'beaches',
    tagSlugs: ['family-friendly', 'budget'],
    status: ArticleStatus.PUBLISHED,
    isFeatured: true,
    viewCount: 128,
    publishedAt: new Date(Date.now() - 5 * 86_400_000),
    translations: [
      {
        locale: Locale.EN,
        title: 'The Beach Guide',
        excerpt: 'Which beaches are worth the trip this season.',
        content:
          '<h2>North shore</h2><p>The north shore beaches are <strong>family-friendly</strong> and free to enter.</p><p>Read more on <a href="https://example.com/beaches">our guide</a>.</p>',
        readingTimeMinutes: 8,
      },
      {
        locale: Locale.AR,
        title: 'دليل الشواطئ',
        excerpt: 'أي الشواطئ تستحق الزيارة هذا الموسم.',
        content:
          '<h2>الشاطئ الشمالي</h2><p>شواطئ الشاطئ الشمالي <strong>مناسبة للعائلات</strong> والدخول مجاني.</p><p>اقرأ المزيد في <a href="https://example.com/beaches">دليلنا</a>.</p>',
      },
    ],
  },
  {
    slug: 'old-city-guide-published',
    authorEmail: 'lina.editor@rawayie.test',
    categorySlug: 'tourism',
    tagSlugs: ['budget'],
    status: ArticleStatus.PUBLISHED,
    viewCount: 42,
    publishedAt: new Date(Date.now() - 2 * 86_400_000),
    translations: [
      {
        locale: Locale.EN,
        title: 'A Budget Tour of the Old City',
        excerpt: 'See the old city without overspending.',
        content:
          '<p>A <strong>published</strong>, EN-only article. Arabic readers fall back to this translation.</p>',
        readingTimeMinutes: 5,
      },
    ],
  },
  {
    slug: 'seaside-restaurants-published',
    authorEmail: 'omar.admin@rawayie.test',
    categorySlug: 'local-business',
    status: ArticleStatus.PUBLISHED,
    viewCount: 7,
    publishedAt: new Date(Date.now() - 1 * 86_400_000),
    translations: [
      {
        locale: Locale.AR,
        title: 'مطاعم البحر',
        excerpt: 'أفضل مطاعم المأكولات البحرية على الواجهة.',
        content:
          '<p>مقال <strong>منشور</strong> بالعربية فقط. قراء الإنجليزية ينتقلون إلى هذه الترجمة.</p>',
      },
    ],
  },
  {
    slug: 'rejected-festival-coverage',
    authorEmail: 'samir.author@rawayie.test',
    categorySlug: 'history',
    tagSlugs: ['adventure'],
    status: ArticleStatus.REJECTED,
    translations: [
      {
        locale: Locale.EN,
        title: 'Festival Coverage Draft',
        excerpt: 'First pass at the summer festival story.',
        content:
          '<p>This article was <strong>rejected</strong> and must stay off the public feed.</p>',
      },
      {
        locale: Locale.AR,
        title: 'تغطية المهرجان',
        excerpt: 'مسودة أولى لتقرير مهرجان الصيف.',
        content:
          '<p>هذا المقال <strong>مرفوض</strong> ويجب ألا يظهر للعموم.</p>',
      },
    ],
  },
];

// ── Comments ──────────────────────────────────────────────────────────────
//
// Exercises every CommentStatus, a 4-level reply thread (c1→c2→c3→c4), and
// the soft-delete placeholder logic (c8 deleted with live reply c9 underneath).
// All comments land on "beach-guide-published" — a PUBLISHED article by an
// AUTHOR, so the public GET endpoint will actually return them.
//
// Tree structure (indentation = nesting depth):
//
//   c1  APPROVED   noor.reader   "Great article about the beaches!"
//     c2  APPROVED   lina.editor   "Thanks! The north shore is my favorite."
//       c3  APPROVED   noor.reader   "Mine too, especially in spring."
//         c4  APPROVED   samir.author  "Glad you both enjoy it!"
//   c5  PENDING    noor.reader   "Is the coastal trail open year-round?"
//   c6  REJECTED   noor.reader   "Spam link removed" (rejected by editor)
//   c7  SPAM       noor.reader   "Buy cheap sunglasses!!!"
//   c8  APPROVED   noor.reader   "This comment is deleted" (soft-deleted)
//     c9  APPROVED   lina.editor   "But this reply is still live."
//
const COMMENT_SEEDS = [
  // ── Top-level thread: 4 levels deep ──────────────────────────────────
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'Great article about the beaches!',
    status: CommentStatus.APPROVED,
    replyToIndex: null as number | null, // top-level
    index: 0,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'lina.editor@rawayie.test',
    content: 'Thanks! The north shore is my favorite.',
    status: CommentStatus.APPROVED,
    replyToIndex: 0, // reply to c1
    index: 1,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'Mine too, especially in spring.',
    status: CommentStatus.APPROVED,
    replyToIndex: 1, // reply to c2
    index: 2,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'samir.author@rawayie.test',
    content: 'Glad you both enjoy it!',
    status: CommentStatus.APPROVED,
    replyToIndex: 2, // reply to c3
    index: 3,
  },
  // ── Remaining statuses ───────────────────────────────────────────────
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'Is the coastal trail open year-round?',
    status: CommentStatus.PENDING,
    replyToIndex: null,
    index: 4,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'Spam link removed',
    status: CommentStatus.REJECTED,
    replyToIndex: null,
    index: 5,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'Buy cheap sunglasses!!!',
    status: CommentStatus.SPAM,
    replyToIndex: null,
    index: 6,
  },
  // ── Soft-deleted parent with live reply ───────────────────────────────
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'noor.reader@rawayie.test',
    content: 'This comment is deleted',
    status: CommentStatus.APPROVED,
    replyToIndex: null,
    index: 7,
    deleted: true,
  },
  {
    articleSlug: 'beach-guide-published',
    authorEmail: 'lina.editor@rawayie.test',
    content: 'But this reply is still live.',
    status: CommentStatus.APPROVED,
    replyToIndex: 7, // reply to c8 (deleted parent)
    index: 8,
  },
];

async function seedComments(): Promise<void> {
  // Resolve article IDs by slug.
  const articleSlugs = [...new Set(COMMENT_SEEDS.map((c) => c.articleSlug))];
  const articles = await prisma.article.findMany({
    where: { slug: { in: articleSlugs } },
    select: { id: true, slug: true },
  });
  const articleIdBySlug = new Map(articles.map((a) => [a.slug, a.id]));

  // Resolve user IDs by email.
  const userEmails = [...new Set(COMMENT_SEEDS.map((c) => c.authorEmail))];
  const users = await prisma.user.findMany({
    where: { email: { in: userEmails } },
    select: { id: true, email: true },
  });
  const userIdByEmail = new Map(users.map((u) => [u.email, u.id]));

  // Moderator for rejected/spam comments.
  const moderator = await prisma.user.findUnique({
    where: { email: 'lina.editor@rawayie.test' },
    select: { id: true },
  });

  // Create comments in index order so parents exist before replies.
  const createdIds: string[] = [];
  for (const seed of COMMENT_SEEDS) {
    const articleId = articleIdBySlug.get(seed.articleSlug);
    const authorId = userIdByEmail.get(seed.authorEmail);
    if (!articleId) throw new Error(`Article '${seed.articleSlug}' not found`);
    if (!authorId) throw new Error(`User '${seed.authorEmail}' not found`);

    const parentId =
      seed.replyToIndex !== null ? createdIds[seed.replyToIndex] : null;

    const comment = await prisma.comment.upsert({
      where: {
        // No unique natural key on Comment — use a composite of content +
        // articleId + authorId to detect re-runs.
        id: `seed-comment-${seed.index}`,
      },
      update: {},
      create: {
        id: `seed-comment-${seed.index}`,
        content: seed.content,
        authorId,
        articleId,
        parentId: parentId ?? null,
        status: seed.status,
        moderatedById:
          seed.status === CommentStatus.REJECTED ||
          seed.status === CommentStatus.SPAM
            ? (moderator?.id ?? null)
            : null,
        moderatedAt:
          seed.status === CommentStatus.REJECTED ||
          seed.status === CommentStatus.SPAM
            ? new Date()
            : null,
        deletedAt: (seed as { deleted?: boolean }).deleted ? new Date() : null,
      },
    });
    createdIds[seed.index] = comment.id;
  }
}

async function upsertCategory(seed: CategorySeed): Promise<void> {
  const parent = seed.parentSlug
    ? await prisma.category.findUnique({ where: { slug: seed.parentSlug } })
    : null;
  if (seed.parentSlug && !parent) {
    throw new Error(`Parent category '${seed.parentSlug}' not found`);
  }

  const category = await prisma.category.upsert({
    where: { slug: seed.slug },
    update: parent ? { parentId: parent.id } : {},
    create: {
      slug: seed.slug,
      parentId: parent?.id ?? null,
      order: seed.order ?? 0,
    },
  });

  for (const t of seed.translations) {
    await prisma.categoryTranslation.upsert({
      where: {
        categoryId_locale: { categoryId: category.id, locale: t.locale },
      },
      update: { name: t.name, description: t.description ?? null },
      create: {
        categoryId: category.id,
        locale: t.locale,
        name: t.name,
        description: t.description ?? null,
      },
    });
  }
}

async function upsertTag(seed: TagSeed): Promise<void> {
  const tag = await prisma.tag.upsert({
    where: { slug: seed.slug },
    update: {},
    create: { slug: seed.slug },
  });

  for (const t of seed.translations) {
    await prisma.tagTranslation.upsert({
      where: { tagId_locale: { tagId: tag.id, locale: t.locale } },
      update: { name: t.name },
      create: { tagId: tag.id, locale: t.locale, name: t.name },
    });
  }
}

async function upsertUser(seed: UserSeed, passwordHash: string): Promise<void> {
  await prisma.user.upsert({
    where: { email: seed.email },
    // Never clobber an existing account on re-run — a manually changed
    // password, role or name survives a re-seed.
    update: {},
    create: {
      email: seed.email,
      name: seed.name,
      role: seed.role,
      passwordHash,
    },
  });
}

async function upsertArticle(seed: ArticleSeed): Promise<void> {
  const author = await prisma.user.findUnique({
    where: { email: seed.authorEmail },
  });
  if (!author) {
    throw new Error(`Author '${seed.authorEmail}' not found`);
  }

  const category = seed.categorySlug
    ? await prisma.category.findUnique({ where: { slug: seed.categorySlug } })
    : null;
  if (seed.categorySlug && !category) {
    throw new Error(`Category '${seed.categorySlug}' not found`);
  }

  const tags = seed.tagSlugs?.length
    ? await prisma.tag.findMany({ where: { slug: { in: seed.tagSlugs } } })
    : [];
  if (tags.length !== (seed.tagSlugs?.length ?? 0)) {
    throw new Error(
      `One or more tag slugs not found for article '${seed.slug}'`,
    );
  }
  const incomingTagIds = new Set(tags.map((t) => t.id));

  const article = await prisma.article.upsert({
    where: { slug: seed.slug },
    update: {
      authorId: author.id,
      categoryId: category?.id ?? null,
      status: seed.status,
      isFeatured: seed.isFeatured ?? false,
      viewCount: seed.viewCount ?? 0,
      publishedAt: seed.publishedAt ?? null,
    },
    create: {
      slug: seed.slug,
      authorId: author.id,
      categoryId: category?.id ?? null,
      status: seed.status,
      isFeatured: seed.isFeatured ?? false,
      viewCount: seed.viewCount ?? 0,
      publishedAt: seed.publishedAt ?? null,
    },
  });

  for (const t of seed.translations) {
    await prisma.articleTranslation.upsert({
      where: {
        articleId_locale: { articleId: article.id, locale: t.locale },
      },
      update: {
        title: t.title,
        excerpt: t.excerpt,
        content: t.content,
        readingTimeMinutes: t.readingTimeMinutes ?? null,
      },
      create: {
        articleId: article.id,
        locale: t.locale,
        title: t.title,
        excerpt: t.excerpt,
        content: t.content,
        readingTimeMinutes: t.readingTimeMinutes ?? null,
      },
    });
  }

  // Diff the tag join rows instead of delete-all-then-create so the article
  // never briefly shows zero tags mid-seed (same pattern as ArticlesService).
  const existing = await prisma.articleTag.findMany({
    where: { articleId: article.id },
    select: { tagId: true },
  });
  const currentTagIds = new Set(existing.map((r) => r.tagId));
  const toDelete = [...currentTagIds].filter((id) => !incomingTagIds.has(id));
  const toAdd = [...incomingTagIds].filter((id) => !currentTagIds.has(id));
  if (toDelete.length > 0) {
    await prisma.articleTag.deleteMany({
      where: { articleId: article.id, tagId: { in: toDelete } },
    });
  }
  if (toAdd.length > 0) {
    await prisma.articleTag.createMany({
      data: toAdd.map((tagId) => ({ articleId: article.id, tagId })),
    });
  }
}

// ── Bookmarks ─────────────────────────────────────────────────────────────
//
// A handful of bookmarks so the listing/filtering endpoints have fixtures
// without triggering real events. Idempotent via upsert on the composite
// unique key (userId, articleId).

const BOOKMARK_SEEDS = [
  {
    userEmail: 'noor.reader@rawayie.test',
    articleSlug: 'beach-guide-published',
  },
  {
    userEmail: 'noor.reader@rawayie.test',
    articleSlug: 'old-city-guide-published',
  },
  {
    userEmail: 'samir.author@rawayie.test',
    articleSlug: 'old-city-guide-published',
  },
  {
    userEmail: 'omar.admin@rawayie.test',
    articleSlug: 'seaside-restaurants-published',
  },
];

async function seedBookmarks(): Promise<void> {
  const userEmails = [...new Set(BOOKMARK_SEEDS.map((b) => b.userEmail))];
  const articleSlugs = [...new Set(BOOKMARK_SEEDS.map((b) => b.articleSlug))];

  const users = await prisma.user.findMany({
    where: { email: { in: userEmails } },
    select: { id: true, email: true },
  });
  const userIdByEmail = new Map(users.map((u) => [u.email, u.id]));

  const articles = await prisma.article.findMany({
    where: { slug: { in: articleSlugs } },
    select: { id: true, slug: true },
  });
  const articleIdBySlug = new Map(articles.map((a) => [a.slug, a.id]));

  for (const seed of BOOKMARK_SEEDS) {
    const userId = userIdByEmail.get(seed.userEmail);
    const articleId = articleIdBySlug.get(seed.articleSlug);
    if (!userId) throw new Error(`User '${seed.userEmail}' not found`);
    if (!articleId) throw new Error(`Article '${seed.articleSlug}' not found`);

    await prisma.bookmark.upsert({
      where: { userId_articleId: { userId, articleId } },
      update: {},
      create: { userId, articleId },
    });
  }
}

// ── Notifications ──────────────────────────────────────────────────────────
//
// One of each type with a mix of read/unread — gives fixtures for the
// ordering/filtering tests in step 14 without triggering real events.

const NOTIFICATION_SEEDS = [
  {
    userEmail: 'samir.author@rawayie.test',
    type: NotificationType.ARTICLE_PUBLISHED,
    payload: { articleId: 'placeholder', slug: 'beach-guide-published' },
    isRead: false,
  },
  {
    userEmail: 'lina.editor@rawayie.test',
    type: NotificationType.COMMENT_REPLY,
    payload: {
      commentId: 'placeholder',
      parentCommentId: 'placeholder',
      articleId: 'placeholder',
    },
    isRead: false,
  },
  {
    userEmail: 'samir.author@rawayie.test',
    type: NotificationType.COMMENT_MODERATED,
    payload: {
      commentId: 'placeholder',
      articleId: 'placeholder',
      action: 'approved',
    },
    isRead: true,
  },
];

async function seedNotifications(): Promise<void> {
  const userEmails = [...new Set(NOTIFICATION_SEEDS.map((n) => n.userEmail))];
  const users = await prisma.user.findMany({
    where: { email: { in: userEmails } },
    select: { id: true, email: true },
  });
  const userIdByEmail = new Map(users.map((u) => [u.email, u.id]));

  // Resolve real IDs for payloads.
  const beachArticle = await prisma.article.findUnique({
    where: { slug: 'beach-guide-published' },
    select: { id: true },
  });
  const firstComment = await prisma.comment.findUnique({
    where: { id: 'seed-comment-0' },
    select: { id: true },
  });
  const secondComment = await prisma.comment.findUnique({
    where: { id: 'seed-comment-1' },
    select: { id: true },
  });

  const resolved = NOTIFICATION_SEEDS.map((seed, i) => {
    const userId = userIdByEmail.get(seed.userEmail);
    if (!userId) throw new Error(`User '${seed.userEmail}' not found`);

    const payload = { ...seed.payload };
    // Fill in real IDs where we used 'placeholder'.
    if (payload.articleId === 'placeholder' && beachArticle) {
      payload.articleId = beachArticle.id;
    }
    if (payload.commentId === 'placeholder' && firstComment) {
      payload.commentId =
        i === 0 ? (firstComment?.id ?? '') : (secondComment?.id ?? '');
    }
    if (payload.parentCommentId === 'placeholder' && firstComment) {
      payload.parentCommentId = firstComment.id;
    }

    return { userId, type: seed.type, payload, isRead: seed.isRead };
  });

  for (const [i, seed] of resolved.entries()) {
    await prisma.notification.upsert({
      where: { id: `seed-notification-${i}` },
      update: {},
      create: {
        id: `seed-notification-${i}`,
        userId: seed.userId,
        type: seed.type,
        payload: seed.payload,
        isRead: seed.isRead,
      },
    });
  }
}

async function main(): Promise<void> {
  for (const seed of CATEGORY_SEEDS) {
    await upsertCategory(seed);
  }
  for (const seed of TAG_SEEDS) {
    await upsertTag(seed);
  }

  const passwordHash = await argon2.hash(DEV_PASSWORD, {
    type: argon2.argon2id,
  });
  for (const seed of USER_SEEDS) {
    await upsertUser(seed, passwordHash);
  }

  for (const seed of ARTICLE_SEEDS) {
    await upsertArticle(seed);
  }

  await seedComments();
  await seedBookmarks();
  await seedNotifications();

  const [
    categories,
    tags,
    users,
    articles,
    comments,
    bookmarks,
    notifications,
  ] = await Promise.all([
    prisma.category.count(),
    prisma.tag.count(),
    prisma.user.count(),
    prisma.article.count(),
    prisma.comment.count(),
    prisma.bookmark.count(),
    prisma.notification.count(),
  ]);
  console.log(
    `Seeded ${categories} categories, ${tags} tags, ${users} users, ${articles} articles, ${comments} comments, ${bookmarks} bookmarks and ${notifications} notifications`,
  );
  console.log(`Dev login password for all seeded users: ${DEV_PASSWORD}`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
