import { prisma } from "@/lib/prisma";
import { directoryKindLabel } from "@/lib/directory-config";
import type { UsedKeyword } from "@/lib/seo/score";

// Choices the article editor needs besides the article itself.

/**
 * Pillar guides (slug → title), approved directory listings (slug → "Name · Business")
 * and the focus keywords other articles already use (for the SEO score's "unique keyword" check).
 */
export async function getEditorChoices() {
  const [pillars, listings, englishKeywords, translatedKeywords] = await Promise.all([
    prisma.article
      .findMany({ where: { isPillar: true }, orderBy: { title: "asc" }, select: { slug: true, title: true } })
      .catch(() => []),
    prisma.listing
      .findMany({ where: { status: "APPROVED" }, orderBy: { name: "asc" }, select: { slug: true, name: true, kind: true } })
      .catch(() => []),
    prisma.article
      .findMany({
        where: { focusKeyword: { not: null }, status: { not: "ARCHIVED" } },
        select: { id: true, title: true, focusKeyword: true },
      })
      .catch(() => []),
    prisma.articleTranslation
      .findMany({
        where: { focusKeyword: { not: null }, article: { status: { not: "ARCHIVED" } } },
        select: { articleId: true, title: true, focusKeyword: true },
      })
      .catch(() => []),
  ]);
  const usedKeywords: UsedKeyword[] = [
    ...englishKeywords.map((a) => ({ articleId: a.id, title: a.title, keyword: a.focusKeyword ?? "" })),
    ...translatedKeywords.map((t) => ({ articleId: t.articleId, title: t.title, keyword: t.focusKeyword ?? "" })),
  ].filter((k) => k.keyword.trim());
  return {
    pillars: pillars.map((p) => ({ value: p.slug, label: p.title })),
    listings: listings.map((l) => ({ value: l.slug, label: `${l.name} · ${directoryKindLabel[l.kind]}` })),
    usedKeywords,
  };
}
