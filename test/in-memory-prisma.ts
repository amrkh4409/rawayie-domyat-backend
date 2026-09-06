// test/in-memory-prisma.ts
//
// Shared in-memory Prisma used by the e2e suites (M1 auth + M2 taxonomy + M3
// articles). Each suite boots the real AppModule over real HTTP with ONLY the
// database swapped out: this class mirrors the exact subset of the Prisma API
// the app's services use (users, refresh tokens, audit logs, categories, tags,
// articles and their translations/joins), including the semantics those
// services rely on:
//   - P2002 unique violations on duplicate email / slug / (parentId, locale)
//   - P2025 on delete of a missing record / connect to a missing tag
//   - relation includes (translations, children, author, tags) and _count
//   - SetNull behavior on category delete (children's parentId -> null)
//   - the article view-count `increment` update (stored as { increment: n })
//   - the article search tsvector query ($queryRaw emulated against the
//     translation rows, locale-scoped like the real generated column)
// Refresh-token rotation / reuse detection live in AuthService and work
// against these rows untouched.
//
// M3-specific test hooks:
//   - failViewCountIncrement — when true, article.update() rejects for a
//     viewCount increment, exercising the fire-and-forget .catch() path in
//     ArticlesService.findBySlug (§6.3).

import {
  ArticleStatus,
  CommentStatus,
  Locale,
  NotificationType,
  Prisma,
  Role,
} from '../generated/prisma/client';

type Row = Record<string, unknown>;

interface FindArgs {
  where?: Row;
  select?: Row;
}
interface CreateArgs {
  data: Row;
  select?: Row;
}
interface UpdateArgs {
  where: Row;
  data: Row;
  select?: Row;
}
interface UpdateManyArgs {
  where: Row;
  data: Row;
}
interface FindManyArgs {
  where?: Row;
  select?: Row;
  skip?: number;
  take?: number;
  orderBy?: Row | Row[];
}

function isPlainObject(value: unknown): value is Row {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

function normalizeNull(value: unknown): unknown {
  return value ?? null;
}

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) {
    return true;
  }
  for (const [key, expected] of Object.entries(where)) {
    if (key === 'OR' && Array.isArray(expected)) {
      if (!expected.some((clause) => matches(row, clause as Row))) {
        return false;
      }
      continue;
    }
    if (isPlainObject(expected)) {
      // { contains: string } — case-insensitive substring
      if (typeof expected.contains === 'string') {
        const actual = row[key];
        if (
          typeof actual !== 'string' ||
          !actual.toLowerCase().includes(expected.contains.toLowerCase())
        ) {
          return false;
        }
        continue;
      }
      // { in: unknown[] }
      if (Array.isArray(expected.in) && !expected.in.includes(row[key])) {
        return false;
      }
      // { not: value } — scalar negation (e.g. slugExists(excludeId))
      if (expected.not !== undefined) {
        if (normalizeNull(row[key]) === normalizeNull(expected.not)) {
          return false;
        }
        continue;
      }
      // Relation filter: { translations: { some: {...} } }
      if (
        isPlainObject(expected.some) &&
        Array.isArray(row[key]) &&
        !row[key].some((child) => matches(child as Row, expected.some as Row))
      ) {
        return false;
      }
      // { gte: Date|string } and { lte: Date|string }
      const actual = row[key];
      const toTime = (v: unknown): number =>
        v instanceof Date
          ? v.getTime()
          : typeof v === 'string'
            ? new Date(v).getTime()
            : NaN;
      if (expected.gte !== undefined && toTime(actual) < toTime(expected.gte)) {
        return false;
      }
      if (expected.lte !== undefined && toTime(actual) > toTime(expected.lte)) {
        return false;
      }
      continue;
    }
    if (normalizeNull(row[key]) !== normalizeNull(expected)) {
      return false;
    }
  }
  return true;
}

function project(row: Row, select: Row | undefined): Row {
  if (!select) {
    return row;
  }
  const out: Row = {};
  for (const [key, value] of Object.entries(select)) {
    if (value === true) {
      out[key] = row[key];
    } else if (isPlainObject(value)) {
      const child = row[key];
      if (Array.isArray(child)) {
        let items = child.map((item: Row) =>
          isPlainObject(item)
            ? project(item, value.select as Row | undefined)
            : item,
        );
        if (typeof value.take === 'number') {
          items = items.slice(0, value.take);
        }
        out[key] = items;
      } else if (child && isPlainObject(child)) {
        out[key] = project(child, value.select as Row | undefined);
      } else {
        out[key] = null;
      }
    }
  }
  return out;
}

function sortRows(rows: Row[], orderBy: Row | Row[] | undefined): Row[] {
  if (!orderBy) {
    return rows;
  }
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const spec of specs) {
      for (const [key, dir] of Object.entries(spec)) {
        // Handle nested { bookmarks: { _count: 'desc' } } — count bookmarks per article
        if (isPlainObject(dir) && '_count' in dir) {
          const aCount = Array.isArray(a[key])
            ? a[key].length
            : (a._count?.bookmarks ?? 0);
          const bCount = Array.isArray(b[key])
            ? b[key].length
            : (b._count?.bookmarks ?? 0);
          const cmp = aCount - bCount;
          if (cmp !== 0) return dir._count === 'desc' ? -cmp : cmp;
          continue;
        }
        const av = a[key];
        const bv = b[key];
        let cmp = 0;
        if (av instanceof Date && bv instanceof Date) {
          cmp = av.getTime() - bv.getTime();
        } else if (typeof av === 'number' && typeof bv === 'number') {
          cmp = av - bv;
        } else {
          cmp = String(av).localeCompare(String(bv));
        }
        if (cmp !== 0) {
          return dir === 'desc' ? -cmp : cmp;
        }
      }
    }
    return 0;
  });
}

function uniqueViolation(
  message: string,
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code: 'P2002',
    clientVersion: 'e2e',
  });
}

function recordNotFound(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    'An operation failed because it depends on one or more records that were required but not found.',
    { code: 'P2025', clientVersion: 'e2e' },
  );
}

export function genId(): string {
  const hex = Array.from({ length: 24 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join('');
  return `c${hex}`;
}

export class InMemoryPrisma {
  readonly users = new Map<string, Row>();
  readonly refreshTokens = new Map<string, Row>();
  readonly auditLogs: Row[] = [];
  readonly categories = new Map<string, Row>();
  readonly categoryTranslations = new Map<string, Row>();
  readonly tags = new Map<string, Row>();
  readonly tagTranslations = new Map<string, Row>();
  readonly articles = new Map<string, Row>();
  readonly articleTranslations = new Map<string, Row>();
  readonly articleTags = new Map<string, Row>();
  readonly mediaRows = new Map<string, Row>();
  readonly comments = new Map<string, Row>();
  readonly bookmarks = new Map<string, Row>();
  readonly notifications = new Map<string, Row>();

  /** Test hook: reject the fire-and-forget view-count increment write. */
  failViewCountIncrement = false;

  readonly user = {
    create: (args: CreateArgs): Row => this.insertUser(args.data, args.select),
    findUnique: (args: FindArgs): Row | null => {
      const row = [...this.users.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = [...this.users.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = [...this.users.values()].filter((candidate) =>
        matches(candidate, args.where),
      );
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number =>
      [...this.users.values()].filter((row) => matches(row, args?.where))
        .length,
    update: (args: UpdateArgs): Row => {
      const row = [...this.users.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) {
        throw new Error('user.update: no matching record');
      }
      const updated: Row = { ...row, ...args.data, updatedAt: new Date() };
      this.users.set(row.id as string, updated);
      return project(updated, args.select);
    },
    updateMany: (args: UpdateManyArgs): { count: number } => {
      let count = 0;
      for (const [key, row] of this.users) {
        if (matches(row, args.where)) {
          Object.assign(row, args.data);
          this.users.set(key, row);
          count += 1;
        }
      }
      return { count };
    },
  };

  readonly refreshToken = {
    create: (args: CreateArgs): Row => {
      const data = args.data;
      const row: Row = {
        id: data.id ?? genId(),
        userId: data.userId,
        tokenHash: data.tokenHash,
        userAgent: data.userAgent ?? null,
        ip: data.ip ?? null,
        expiresAt: data.expiresAt,
        usedAt: null,
        revokedAt: null,
        replacedByTokenId: null,
        createdAt: new Date(),
      };
      this.refreshTokens.set(row.tokenHash as string, row);
      return project(row, args.select);
    },
    findUnique: (args: FindArgs): Row | null => {
      const row = [...this.refreshTokens.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = [...this.refreshTokens.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    update: (args: UpdateArgs): Row => {
      const row = [...this.refreshTokens.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) {
        throw new Error('refreshToken.update: no matching record');
      }
      const updated: Row = { ...row, ...args.data };
      this.refreshTokens.set(row.tokenHash as string, updated);
      return project(updated, args.select);
    },
    updateMany: (args: UpdateManyArgs): { count: number } => {
      let count = 0;
      for (const [key, row] of this.refreshTokens) {
        if (matches(row, args.where)) {
          Object.assign(row, args.data);
          this.refreshTokens.set(key, row);
          count += 1;
        }
      }
      return { count };
    },
  };

  readonly auditLog = {
    create: (args: { data: Row }): Row => {
      const row: Row = { ...args.data, id: args.data.id ?? genId() };
      this.auditLogs.push(row);
      return row;
    },
    findMany: (args: {
      where?: Row;
      orderBy?: Row;
      skip?: number;
      take?: number;
      include?: { actor?: { select?: Row } };
    }): Row[] => {
      let rows = this.auditLogs.filter((r) => matches(r, args.where));
      if (args.orderBy) {
        rows = sortRows(rows, args.orderBy);
      }
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      rows = rows.slice(skip, skip + take);
      if (args.include?.actor) {
        rows = rows.map((r) => {
          const actorId = r.actorId as string | null;
          const user = actorId ? (this.users.get(actorId) ?? null) : null;
          return {
            ...r,
            actor: user ? project(user, args.include!.actor!.select) : null,
          };
        });
      }
      return rows;
    },
    count: (args?: { where?: Row }): number =>
      this.auditLogs.filter((r) => matches(r, args?.where)).length,
  };

  private categoryWithRelations(row: Row): Row {
    const copy = { ...row };
    copy.translations = [...this.categoryTranslations.values()]
      .filter((t) => t.categoryId === row.id)
      .map((t) => ({ ...t }));
    copy.children = [...this.categories.values()]
      .filter((child) => child.parentId === row.id)
      .map((child) => ({ ...child }));
    copy._count = { articles: 0 };
    return copy;
  }

  private categoryRows(where: Row | undefined): Row[] {
    return [...this.categories.values()]
      .map((row) => this.categoryWithRelations(row))
      .filter((row) => matches(row, where));
  }

  private insertCategoryTranslation(data: Row): Row {
    const row: Row = {
      id: data.id ?? genId(),
      categoryId: data.categoryId,
      locale: data.locale,
      name: data.name ?? '',
      description: data.description ?? null,
      createdAt: data.createdAt ?? new Date(),
      updatedAt: data.updatedAt ?? new Date(),
    };
    const clash = [...this.categoryTranslations.values()].some(
      (t) => t.categoryId === row.categoryId && t.locale === row.locale,
    );
    if (clash) {
      throw uniqueViolation(
        'Unique constraint failed on the fields: (`categoryId`,`locale`)',
      );
    }
    this.categoryTranslations.set(row.id as string, row);
    return row;
  }

  private insertCategory(args: CreateArgs): Row {
    const data = args.data;
    const slug = data.slug as string;
    if ([...this.categories.values()].some((row) => row.slug === slug)) {
      throw uniqueViolation('Unique constraint failed on the fields: (`slug`)');
    }
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      slug,
      parentId: data.parentId ?? null,
      order: data.order ?? 0,
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
      deletedAt: null,
    };
    const translationsData = data.translations as
      { create?: Array<Row> } | undefined;
    row.translations = (translationsData?.create ?? []).map((t) =>
      this.insertCategoryTranslation({ ...t, categoryId: row.id }),
    );
    this.categories.set(row.id as string, row);
    return project(row, args.select);
  }

  readonly category = {
    findUnique: (args: FindArgs): Row | null => {
      const row = this.categoryRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = this.categoryRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = sortRows(this.categoryRows(args.where), args.orderBy);
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number =>
      this.categoryRows(args?.where).length,
    create: (args: CreateArgs): Row => this.insertCategory(args),
    update: (args: UpdateArgs): Row => {
      const row = [...this.categories.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) {
        throw recordNotFound();
      }
      const updated: Row = { ...row, ...args.data, updatedAt: new Date() };
      this.categories.set(row.id as string, updated);
      return project(updated, args.select);
    },
    delete: (args: { where: Row }): Row => {
      const row = this.categoryRows(args.where)[0];
      if (!row) {
        throw recordNotFound();
      }
      for (const [key, translation] of [...this.categoryTranslations]) {
        if (translation.categoryId === row.id) {
          this.categoryTranslations.delete(key);
        }
      }
      for (const [key, child] of this.categories) {
        if (child.parentId === row.id) {
          this.categories.set(key, { ...child, parentId: null });
        }
      }
      this.categories.delete(row.id as string);
      return row;
    },
  };

  readonly categoryTranslation = {
    upsert: (args: {
      where: {
        categoryId_locale: { categoryId: string; locale: string };
      };
      update: Row;
      create: Row;
    }): Row => {
      const key = args.where.categoryId_locale;
      const existing = [...this.categoryTranslations.values()].find(
        (t) => t.categoryId === key.categoryId && t.locale === key.locale,
      );
      if (existing) {
        const updated: Row = {
          ...existing,
          ...args.update,
          updatedAt: new Date(),
        };
        this.categoryTranslations.set(existing.id as string, updated);
        return updated;
      }
      return this.insertCategoryTranslation({ ...args.create, ...key });
    },
  };

  private tagWithRelations(row: Row): Row {
    const copy = { ...row };
    copy.translations = [...this.tagTranslations.values()]
      .filter((t) => t.tagId === row.id)
      .map((t) => ({ ...t }));
    return copy;
  }

  private tagRows(where: Row | undefined): Row[] {
    return [...this.tags.values()]
      .map((row) => this.tagWithRelations(row))
      .filter((row) => matches(row, where));
  }

  private insertTagTranslation(data: Row): Row {
    const row: Row = {
      id: data.id ?? genId(),
      tagId: data.tagId,
      locale: data.locale,
      name: data.name ?? '',
      createdAt: data.createdAt ?? new Date(),
      updatedAt: data.updatedAt ?? new Date(),
    };
    const clash = [...this.tagTranslations.values()].some(
      (t) => t.tagId === row.tagId && t.locale === row.locale,
    );
    if (clash) {
      throw uniqueViolation(
        'Unique constraint failed on the fields: (`tagId`,`locale`)',
      );
    }
    this.tagTranslations.set(row.id as string, row);
    return row;
  }

  private insertTag(args: CreateArgs): Row {
    const data = args.data;
    const slug = data.slug as string;
    if ([...this.tags.values()].some((row) => row.slug === slug)) {
      throw uniqueViolation('Unique constraint failed on the fields: (`slug`)');
    }
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      slug,
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
      deletedAt: null,
    };
    const translationsData = data.translations as
      { create?: Array<Row> } | undefined;
    row.translations = (translationsData?.create ?? []).map((t) =>
      this.insertTagTranslation({ ...t, tagId: row.id }),
    );
    this.tags.set(row.id as string, row);
    return project(row, args.select);
  }

  readonly tag = {
    findUnique: (args: FindArgs): Row | null => {
      const row = this.tagRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = this.tagRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = sortRows(this.tagRows(args.where), args.orderBy);
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number => this.tagRows(args?.where).length,
    create: (args: CreateArgs): Row => this.insertTag(args),
    delete: (args: { where: Row }): Row => {
      const row = this.tagRows(args.where)[0];
      if (!row) {
        throw recordNotFound();
      }
      for (const [key, translation] of [...this.tagTranslations]) {
        if (translation.tagId === row.id) {
          this.tagTranslations.delete(key);
        }
      }
      this.tags.delete(row.id as string);
      return row;
    },
  };

  private articleWithRelations(row: Row): Row {
    const copy = { ...row };
    copy.translations = [...this.articleTranslations.values()]
      .filter((t) => t.articleId === row.id)
      .map((t) => ({ ...t }));
    copy.tags = [...this.articleTags.values()]
      .filter((t) => t.articleId === row.id)
      .map((t) => ({ ...t }));
    copy.author = this.users.get(row.authorId as string) ?? null;
    copy.coverImage = row.coverImageId
      ? (this.mediaRows.get(row.coverImageId as string) ?? null)
      : null;
    return copy;
  }

  private articleRows(where: Row | undefined): Row[] {
    return [...this.articles.values()]
      .map((row) => this.articleWithRelations(row))
      .filter((row) => matches(row, where));
  }

  private insertArticleTranslation(data: Row): Row {
    const row: Row = {
      id: data.id ?? genId(),
      articleId: data.articleId,
      locale: data.locale,
      title: data.title,
      excerpt: data.excerpt ?? null,
      content: data.content,
      readingTimeMinutes: data.readingTimeMinutes ?? null,
    };
    const clash = [...this.articleTranslations.values()].some(
      (t) => t.articleId === row.articleId && t.locale === row.locale,
    );
    if (clash) {
      throw uniqueViolation(
        'Unique constraint failed on the fields: (`articleId`,`locale`)',
      );
    }
    this.articleTranslations.set(row.id as string, row);
    return row;
  }

  private insertArticleTag(data: Row): Row {
    const row: Row = { articleId: data.articleId, tagId: data.tagId };
    const key = `${row.articleId as string}:${row.tagId as string}`;
    if (this.articleTags.has(key)) {
      throw uniqueViolation(
        'Unique constraint failed on the fields: (`articleId`,`tagId`)',
      );
    }
    this.articleTags.set(key, row);
    return row;
  }

  private missingRelation(): Prisma.PrismaClientKnownRequestError {
    return new Prisma.PrismaClientKnownRequestError(
      'An operation failed because it depends on one or more records that were required but not found.',
      { code: 'P2025', clientVersion: 'e2e' },
    );
  }

  private insertArticle(args: CreateArgs): Row {
    const data = args.data;
    const slug = data.slug as string;
    if ([...this.articles.values()].some((row) => row.slug === slug)) {
      throw uniqueViolation('Unique constraint failed on the fields: (`slug`)');
    }
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      slug,
      coverImageId: data.coverImageId ?? null,
      authorId: data.authorId,
      categoryId: data.categoryId ?? null,
      status: data.status ?? ArticleStatus.DRAFT,
      publishedAt: data.publishedAt ?? null,
      scheduledAt: data.scheduledAt ?? null,
      viewCount: data.viewCount ?? 0,
      isFeatured: data.isFeatured ?? false,
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
      deletedAt: data.deletedAt ?? null,
    };
    const translationsData = data.translations as
      { create?: Array<Row> } | undefined;
    row.translations = (translationsData?.create ?? []).map((t) =>
      this.insertArticleTranslation({ ...t, articleId: row.id }),
    );
    const tagsData = data.tags as { create?: Array<Row> } | undefined;
    row.tags = (tagsData?.create ?? []).map((entry) => {
      const tagId = (entry.tag as { connect?: { id?: unknown } } | undefined)
        ?.connect?.id as string | undefined;
      if (tagId === undefined || !this.tags.has(tagId)) {
        throw this.missingRelation();
      }
      return this.insertArticleTag({ articleId: row.id, tagId });
    });
    row.coverImage = row.coverImageId
      ? this.mediaRows.get(row.coverImageId as string) ?? null
      : null;
    this.articles.set(row.id as string, row);
    return project(row, args.select);
  }

  /** Applies an update() `tags: { deleteMany, create }` diff to the join rows. */
  private applyArticleTagDiff(articleId: string, tags: Row): void {
    const deleteMany = (tags.deleteMany ?? []) as Array<{ tagId: string }>;
    for (const [key, tagRow] of [...this.articleTags]) {
      if (
        tagRow.articleId === articleId &&
        deleteMany.some((d) => d.tagId === tagRow.tagId)
      ) {
        this.articleTags.delete(key);
      }
    }
    const create = (tags.create ?? []) as Array<Row>;
    for (const entry of create) {
      const tagId = (entry.tag as { connect?: { id?: unknown } } | undefined)
        ?.connect?.id as string | undefined;
      if (tagId === undefined || !this.tags.has(tagId)) {
        throw this.missingRelation();
      }
      this.insertArticleTag({ articleId, tagId });
    }
  }

  readonly article = {
    findUnique: (args: FindArgs): Row | null => {
      const row = this.articleRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = this.articleRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      let rows = this.articleRows(args.where);
      // Handle include BEFORE sorting so _count.bookmarks is available for orderBy
      const inc = (args as unknown as { include?: Row }).include;
      if (inc) {
        rows = rows.map((row) => {
          const copy = { ...row };
          if (inc.translations) {
            const tWhere = inc.translations.where as Row | undefined;
            let trans = [...this.articleTranslations.values()]
              .filter((t) => t.articleId === row.id)
              .filter((t) => !tWhere || matches(t, tWhere));
            const tSelect = inc.translations.select as Row | undefined;
            if (tSelect) {
              trans = trans.map((t) => project(t, tSelect));
            }
            copy.translations = trans;
          }
          if (inc._count?.select?.bookmarks) {
            copy._count = {
              bookmarks: [...this.bookmarks.values()].filter(
                (b) => b.articleId === row.id,
              ).length,
            };
          }
          return copy;
        });
      }
      rows = sortRows(rows, args.orderBy);
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      rows = rows.slice(skip, skip + take);
      return rows.map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number =>
      this.articleRows(args?.where).length,
    groupBy: (args: { by: string[]; _count?: boolean; where?: Row }): Row[] => {
      const rows = this.articleRows(args.where);
      const groups = new Map<string, number>();
      for (const row of rows) {
        const key = String(row[args.by[0]] ?? 'null');
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }
      return [...groups.entries()].map(([status, count]) => ({
        status,
        _count: count,
      }));
    },
    create: (args: CreateArgs): Row => this.insertArticle(args),
    // Returns a real Promise (not a synchronous throw) so the fire-and-forget
    // view-count path in findBySlug can .catch() a failed increment without
    // 500ing the article read.
    update: (args: UpdateArgs): Promise<Row> =>
      Promise.resolve().then(() => {
        const row = [...this.articles.values()].find((candidate) =>
          matches(candidate, args.where),
        );
        if (!row) {
          throw recordNotFound();
        }
        const increment = args.data.viewCount as { increment?: unknown } | null;
        if (
          this.failViewCountIncrement &&
          increment !== null &&
          increment !== undefined &&
          typeof increment === 'object' &&
          'increment' in increment
        ) {
          throw new Error('simulated view-count write failure');
        }
        const updated: Row = { ...row };
        for (const [key, value] of Object.entries(args.data)) {
          if (key === 'tags') {
            this.applyArticleTagDiff(row.id as string, value as Row);
            continue;
          }
          if (isPlainObject(value) && typeof value.increment === 'number') {
            const current = typeof updated[key] === 'number' ? updated[key] : 0;
            updated[key] = current + value.increment;
            continue;
          }
          updated[key] = value;
        }
        updated.updatedAt = new Date();
        this.articles.set(row.id as string, updated);
        return project(this.articleWithRelations(updated), args.select);
      }),
  };

  readonly articleTranslation = {
    upsert: (args: {
      where: {
        articleId_locale: { articleId: string; locale: string };
      };
      update: Row;
      create: Row;
    }): Row => {
      const key = args.where.articleId_locale;
      const existing = [...this.articleTranslations.values()].find(
        (t) => t.articleId === key.articleId && t.locale === key.locale,
      );
      if (existing) {
        const updated: Row = { ...existing, ...args.update };
        this.articleTranslations.set(existing.id as string, updated);
        return updated;
      }
      return this.insertArticleTranslation({ ...args.create, ...key });
    },
  };

  private insertMedia(args: CreateArgs): Row {
    const data = args.data;
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      url: data.url,
      storageKey: data.storageKey,
      mimeType: data.mimeType,
      size: data.size ?? 0,
      width: data.width ?? null,
      height: data.height ?? null,
      alt: data.alt ?? null,
      uploadedById: data.uploadedById,
      createdAt: data.createdAt ?? now,
    };
    this.mediaRows.set(row.id as string, row);
    const out = project(row, args.select);
    if (args.include?.uploadedBy) {
      out.uploadedBy = this.users.get(row.uploadedById as string)
        ? { name: (this.users.get(row.uploadedById as string) as Row).name }
        : { name: 'Unknown' };
    }
    return out;
  }

  readonly media = {
    findUnique: (args: FindArgs): Row | null => {
      const row = [...this.mediaRows.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) return null;
      const out = project(row, args.select);
      if (args.include?.uploadedBy) {
        out.uploadedBy = this.users.get(row.uploadedById as string)
          ? { name: (this.users.get(row.uploadedById as string) as Row).name }
          : { name: 'Unknown' };
      }
      return out;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = [...this.mediaRows.values()]
        .filter((candidate) => matches(candidate, args.where))
        .sort((a, b) => {
          const aDate = a.createdAt as Date;
          const bDate = b.createdAt as Date;
          return bDate.getTime() - aDate.getTime();
        });
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows.slice(skip, skip + take).map((row) => {
        const out = project(row, args.select);
        if (args.include?.uploadedBy) {
          out.uploadedBy = this.users.get(row.uploadedById as string)
            ? { name: (this.users.get(row.uploadedById as string) as Row).name }
            : { name: 'Unknown' };
        }
        return out;
      });
    },
    count: (args?: { where?: Row }): number =>
      [...this.mediaRows.values()].filter((row) => matches(row, args?.where))
        .length,
    create: (args: CreateArgs): Row => this.insertMedia(args),
    delete: (args: { where: Row }): Row => {
      const row = [...this.mediaRows.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) {
        throw recordNotFound();
      }
      // Cascade: SetNull on articles.coverImageId
      for (const [key, article] of this.articles) {
        if (article.coverImageId === row.id) {
          this.articles.set(key, { ...article, coverImageId: null });
        }
      }
      this.mediaRows.delete(row.id as string);
      return row;
    },
  };

  private commentWithRelations(row: Row): Row {
    const copy = { ...row };
    const author = this.users.get(copy.authorId as string);
    if (author) {
      copy.author = { ...author };
    }
    const article = this.articles.get(copy.articleId as string);
    if (article) {
      const articleCopy = { ...article };
      const translations = [...this.articleTranslations.values()]
        .filter((t) => t.articleId === article.id)
        .map((t) => ({ ...t }));
      articleCopy.translations = translations;
      copy.article = articleCopy;
    }
    if (copy.parentId) {
      const parent = this.comments.get(copy.parentId as string);
      if (parent) {
        copy.parent = { ...parent };
      }
    }
    return copy;
  }

  private commentRows(where: Row | undefined): Row[] {
    return [...this.comments.values()]
      .map((row) => this.commentWithRelations(row))
      .filter((row) => matches(row, where));
  }

  private insertComment(args: CreateArgs): Row {
    const data = args.data;
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      content: data.content,
      authorId: data.authorId,
      articleId: data.articleId,
      parentId: data.parentId ?? null,
      status: data.status ?? CommentStatus.PENDING,
      moderatedById: null,
      moderatedAt: null,
      createdAt: data.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    };
    this.comments.set(row.id as string, row);
    return project(this.commentWithRelations(row), args.select);
  }

  readonly comment = {
    findUnique: (args: FindArgs): Row | null => {
      const row = this.commentRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = this.commentRows(args.where)[0];
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = sortRows(this.commentRows(args.where), args.orderBy);
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number =>
      this.commentRows(args?.where).length,
    create: (args: CreateArgs): Row => this.insertComment(args),
    update: (args: UpdateArgs): Row => {
      const row = [...this.comments.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) {
        throw recordNotFound();
      }
      const updated: Row = { ...row, ...args.data, updatedAt: new Date() };
      this.comments.set(row.id as string, updated);
      return project(this.commentWithRelations(updated), args.select);
    },
  };

  // ── Bookmarks ─────────────────────────────────────────────────────────

  private bookmarkWithRelations(row: Row): Row {
    const copy = { ...row };
    const article = this.articles.get(copy.articleId as string);
    if (article) {
      const articleCopy = { ...article };
      const translations = [...this.articleTranslations.values()]
        .filter((t) => t.articleId === article.id)
        .map((t) => ({ ...t }));
      articleCopy.translations = translations;
      copy.article = articleCopy;
    }
    return copy;
  }

  private insertBookmark(args: CreateArgs): Row {
    const data = args.data;
    const userId = data.userId as string;
    const articleId = data.articleId as string;

    // Enforce @@unique([userId, articleId])
    const existing = [...this.bookmarks.values()].find(
      (b) => b.userId === userId && b.articleId === articleId,
    );
    if (existing) {
      throw uniqueViolation('bookmarks', ['userId', 'articleId']);
    }

    const row: Row = {
      id: data.id ?? genId(),
      userId,
      articleId,
      createdAt: data.createdAt ?? new Date(),
    };
    this.bookmarks.set(row.id as string, row);
    return project(this.bookmarkWithRelations(row), args.select);
  }

  readonly bookmark = {
    findUnique: (args: FindArgs): Row | null => {
      const where = args.where;
      if (where?.userId_articleId) {
        const composite = where.userId_articleId as {
          userId: string;
          articleId: string;
        };
        const row = [...this.bookmarks.values()].find(
          (b) =>
            b.userId === composite.userId &&
            b.articleId === composite.articleId,
        );
        return row ? project(row, args.select) : null;
      }
      const row = [...this.bookmarks.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = [...this.bookmarks.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = [...this.bookmarks.values()]
        .filter((candidate) => matches(candidate, args.where))
        .sort((a, b) => {
          const aDate = a.createdAt as Date;
          const bDate = b.createdAt as Date;
          return bDate.getTime() - aDate.getTime();
        });
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(this.bookmarkWithRelations(row), args.select));
    },
    count: (args?: { where?: Row }): number =>
      [...this.bookmarks.values()].filter((row) => matches(row, args?.where))
        .length,
    create: (args: CreateArgs): Row => this.insertBookmark(args),
    delete: (args: { where: { id: string } }): Row => {
      const row = this.bookmarks.get(args.where.id);
      if (!row) throw recordNotFound();
      this.bookmarks.delete(args.where.id);
      return row;
    },
  };

  // ── Notifications ─────────────────────────────────────────────────────

  private insertNotification(args: CreateArgs): Row {
    const data = args.data;
    const row: Row = {
      id: data.id ?? genId(),
      userId: data.userId,
      type: data.type,
      payload: data.payload ?? {},
      isRead: data.isRead ?? false,
      createdAt: data.createdAt ?? new Date(),
    };
    this.notifications.set(row.id as string, row);
    return project(row, args.select);
  }

  readonly notification = {
    findUnique: (args: FindArgs): Row | null => {
      const row = [...this.notifications.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findFirst: (args: FindArgs): Row | null => {
      const row = [...this.notifications.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      return row ? project(row, args.select) : null;
    },
    findMany: (args: FindManyArgs): Row[] => {
      const rows = [...this.notifications.values()]
        .filter((candidate) => matches(candidate, args.where))
        .sort((a, b) => {
          const aDate = a.createdAt as Date;
          const bDate = b.createdAt as Date;
          return bDate.getTime() - aDate.getTime();
        });
      const skip = args.skip ?? 0;
      const take = args.take ?? rows.length;
      return rows
        .slice(skip, skip + take)
        .map((row) => project(row, args.select));
    },
    count: (args?: { where?: Row }): number =>
      [...this.notifications.values()].filter((row) =>
        matches(row, args?.where),
      ).length,
    create: (args: CreateArgs): Row => this.insertNotification(args),
    update: (args: UpdateArgs): Row => {
      const row = [...this.notifications.values()].find((candidate) =>
        matches(candidate, args.where),
      );
      if (!row) throw recordNotFound();
      const updated: Row = { ...row, ...args.data };
      this.notifications.set(row.id as string, updated);
      return project(updated, args.select);
    },
    updateMany: (args: UpdateManyArgs): { count: number } => {
      let count = 0;
      for (const [key, row] of this.notifications) {
        if (matches(row, args.where)) {
          Object.assign(row, args.data);
          this.notifications.set(key, row);
          count += 1;
        }
      }
      return { count };
    },
  };

  readonly $transaction = (
    arg: Row[] | ((tx: unknown) => Promise<unknown>),
  ): Promise<unknown> => {
    if (Array.isArray(arg)) {
      return Promise.resolve(arg);
    }
    return arg(this);
  };

  // Emulates the generated-tsvector search query from ArticlesService
  // (searchPublishedArticleIds). The in-memory store is the tag function, so
  // it receives the raw template + interpolated values directly: [locale,
  // config, term]. Non-search raw queries keep returning [].
  readonly $queryRaw = (query: unknown, ...values: unknown[]): Row[] => {
    const template = Array.isArray(query)
      ? query.join('\n')
      : ((query as { sql?: string } | null)?.sql ?? '');
    const params =
      values.length > 0
        ? values
        : ((query as { values?: unknown[] } | null)?.values ?? []);
    // date_trunc registration bucketing for DashboardService.getUserStats
    if (template.includes('date_trunc') && template.includes('"users"')) {
      const intervalStr = String(params[0] ?? '30 days');
      const num = parseInt(intervalStr, 10);
      const since = new Date();
      since.setDate(since.getDate() - (isNaN(num) ? 30 : num));
      const buckets = new Map<string, number>();
      for (const user of this.users.values()) {
        const created = user.createdAt as Date;
        if (created < since) continue;
        const day = new Date(created);
        day.setHours(0, 0, 0, 0);
        const key = day.toISOString();
        buckets.set(key, (buckets.get(key) ?? 0) + 1);
      }
      return [...buckets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, count]) => ({ day: new Date(day), count: BigInt(count) }));
    }
    if (!template.includes('websearch_to_tsquery')) {
      return [];
    }
    const localeParam = params[0] as string | undefined;
    const termParam = params[2] as string | undefined;
    const locale = String(localeParam ?? '').toUpperCase();
    const term = String(termParam ?? '')
      .trim()
      .toLowerCase();
    if (!term) {
      return [];
    }
    const hits: Row[] = [];
    for (const translation of this.articleTranslations.values()) {
      if (String(translation.locale).toUpperCase() !== locale) {
        continue;
      }
      const article = this.articles.get(translation.articleId as string);
      if (
        !article ||
        article.status !== ArticleStatus.PUBLISHED ||
        article.deletedAt !== null
      ) {
        continue;
      }
      const haystack = [
        translation.title,
        translation.excerpt,
        translation.content,
      ]
        .filter((value) => value != null)
        .map((value) => String(value as string).toLowerCase())
        .join(' ');
      if (haystack.includes(term)) {
        hits.push({ id: article.id });
      }
    }
    return hits;
  };
  readonly $connect = (): void => undefined;
  readonly $disconnect = (): void => undefined;

  insertUser(data: Row, select?: Row): Row {
    const email = data.email as string;
    if ([...this.users.values()].some((row) => row.email === email)) {
      throw uniqueViolation(
        'Unique constraint failed on the fields: (`email`)',
      );
    }
    const now = new Date();
    const row: Row = {
      id: data.id ?? genId(),
      email,
      passwordHash: data.passwordHash ?? '',
      name: data.name ?? '',
      avatarUrl: data.avatarUrl ?? null,
      bio: data.bio ?? null,
      role: data.role ?? Role.USER,
      isActive: data.isActive ?? true,
      isBanned: data.isBanned ?? false,
      emailVerifiedAt: data.emailVerifiedAt ?? null,
      createdAt: data.createdAt ?? now,
      updatedAt: data.updatedAt ?? now,
      deletedAt: data.deletedAt ?? null,
    };
    this.users.set(row.id as string, row);
    return project(row, select);
  }

  /** Test-only seeding (bypasses the register endpoint's USER-only rule). */
  seedUser(overrides: {
    id: string;
    email: string;
    name?: string;
    role?: Role;
    createdAt?: Date;
  }): void {
    this.insertUser({
      id: overrides.id,
      email: overrides.email,
      name: overrides.name ?? 'Seeded User',
      passwordHash: 'not-a-real-hash',
      role: overrides.role ?? Role.USER,
      createdAt: overrides.createdAt ?? new Date(),
    });
  }

  /** Test-only seeding of a category + its translation rows. */
  seedCategory(overrides: {
    id?: string;
    slug: string;
    parentId?: string | null;
    order?: number;
    translations: Array<{
      locale: string;
      name: string;
      description?: string | null;
    }>;
  }): void {
    this.insertCategory({
      data: {
        id: overrides.id,
        slug: overrides.slug,
        parentId: overrides.parentId ?? null,
        order: overrides.order ?? 0,
        translations: { create: overrides.translations },
      },
    });
  }

  /** Test-only seeding of a tag + its translation rows. */
  seedTag(overrides: {
    id?: string;
    slug: string;
    translations: Array<{ locale: string; name: string }>;
  }): void {
    this.insertTag({
      data: {
        id: overrides.id,
        slug: overrides.slug,
        translations: { create: overrides.translations },
      },
    });
  }

  /** Test-only seeding of an article + its translation rows. */
  seedArticle(overrides: {
    id?: string;
    slug: string;
    authorId: string;
    status?: ArticleStatus;
    categoryId?: string | null;
    coverImageId?: string | null;
    viewCount?: number;
    publishedAt?: Date | null;
    scheduledAt?: Date | null;
    isFeatured?: boolean;
    deletedAt?: Date | null;
    translations: Array<{
      locale: Locale;
      title: string;
      excerpt?: string | null;
      content: string;
      readingTimeMinutes?: number | null;
    }>;
  }): void {
    this.insertArticle({
      data: {
        id: overrides.id,
        slug: overrides.slug,
        authorId: overrides.authorId,
        status: overrides.status ?? ArticleStatus.DRAFT,
        categoryId: overrides.categoryId ?? null,
        coverImageId: overrides.coverImageId ?? null,
        viewCount: overrides.viewCount ?? 0,
        publishedAt: overrides.publishedAt ?? null,
        scheduledAt: overrides.scheduledAt ?? null,
        isFeatured: overrides.isFeatured ?? false,
        deletedAt: overrides.deletedAt ?? null,
        translations: { create: overrides.translations },
      },
    });
  }

  /** Test-only seeding of a media row. */
  seedMedia(overrides: {
    id?: string;
    url: string;
    storageKey: string;
    mimeType?: string;
    size?: number;
    width?: number | null;
    height?: number | null;
    alt?: string | null;
    uploadedById: string;
  }): void {
    this.insertMedia({
      data: {
        id: overrides.id,
        url: overrides.url,
        storageKey: overrides.storageKey,
        mimeType: overrides.mimeType ?? 'image/webp',
        size: overrides.size ?? 0,
        width: overrides.width ?? null,
        height: overrides.height ?? null,
        alt: overrides.alt ?? null,
        uploadedById: overrides.uploadedById,
      },
    });
  }

  /** Test-only seeding of a comment row. */
  seedComment(overrides: {
    id?: string;
    content: string;
    authorId: string;
    articleId: string;
    parentId?: string | null;
    status?: CommentStatus;
    moderatedById?: string | null;
    moderatedAt?: Date | null;
    createdAt?: Date;
    deletedAt?: Date | null;
  }): Row {
    const now = new Date();
    const row: Row = {
      id: overrides.id ?? genId(),
      content: overrides.content,
      authorId: overrides.authorId,
      articleId: overrides.articleId,
      parentId: overrides.parentId ?? null,
      status: overrides.status ?? CommentStatus.PENDING,
      moderatedById: overrides.moderatedById ?? null,
      moderatedAt: overrides.moderatedAt ?? null,
      createdAt: overrides.createdAt ?? now,
      updatedAt: now,
      deletedAt: overrides.deletedAt ?? null,
    };
    this.comments.set(row.id as string, row);
    return row;
  }

  /** Test-only seeding of a bookmark row. */
  seedBookmark(overrides: {
    id?: string;
    userId: string;
    articleId: string;
    createdAt?: Date;
  }): Row {
    const row: Row = {
      id: overrides.id ?? genId(),
      userId: overrides.userId,
      articleId: overrides.articleId,
      createdAt: overrides.createdAt ?? new Date(),
    };
    this.bookmarks.set(row.id as string, row);
    return row;
  }

  /** Test-only seeding of a notification row. */
  seedNotification(overrides: {
    id?: string;
    userId: string;
    type: NotificationType;
    payload?: Record<string, unknown>;
    isRead?: boolean;
    createdAt?: Date;
  }): Row {
    const row: Row = {
      id: overrides.id ?? genId(),
      userId: overrides.userId,
      type: overrides.type,
      payload: overrides.payload ?? {},
      isRead: overrides.isRead ?? false,
      createdAt: overrides.createdAt ?? new Date(),
    };
    this.notifications.set(row.id as string, row);
    return row;
  }

  reset(): void {
    this.users.clear();
    this.refreshTokens.clear();
    this.auditLogs.length = 0;
    this.categories.clear();
    this.categoryTranslations.clear();
    this.tags.clear();
    this.tagTranslations.clear();
    this.articles.clear();
    this.articleTranslations.clear();
    this.articleTags.clear();
    this.mediaRows.clear();
    this.comments.clear();
    this.bookmarks.clear();
    this.notifications.clear();
    this.failViewCountIncrement = false;
  }
}
