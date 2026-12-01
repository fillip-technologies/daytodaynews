import { countLinks, countWords } from "@/lib/article-extras";

// Live on-page SEO score for the article editor, in the spirit of RankMath.
// Every check is a plain rule run on what is being typed (nothing is sent to
// Google or any other service). A passed check earns its full weight, a partly
// met one half, a failed one nothing; the total is shown as 0–100. A high score
// means the basics are in place, it does not promise a ranking. Pure module.

export type CheckStatus = "pass" | "warn" | "fail" | "na";
export type CheckGroup = "basic" | "additional" | "title" | "content";

export type SeoCheck = {
  id: string;
  group: CheckGroup;
  weight: number;
  status: CheckStatus;
  /** What was checked, with the measured value. */
  text: string;
  /** How to fix it, shown while the check is not passed. */
  hint?: string;
};

export type SeoAnalysis = {
  score: number;
  checks: SeoCheck[];
  counts: { pass: number; warn: number; fail: number };
};

export const GROUP_LABELS: Record<CheckGroup, string> = {
  basic: "Basic SEO",
  additional: "Additional",
  title: "Title readability",
  content: "Content readability",
};

export const GROUP_ORDER: CheckGroup[] = ["basic", "additional", "title", "content"];

export type ArticleFormat = "news" | "explainer" | "howto" | "comparison" | "report" | "guide" | "sponsored";

/** Word-count targets per article format (the 90-day plan's lengths). */
export const ARTICLE_FORMATS: Record<ArticleFormat, { label: string; min: number; max: number }> = {
  news: { label: "News", min: 500, max: 900 },
  explainer: { label: "Explainer", min: 1200, max: 1800 },
  howto: { label: "How-to guide", min: 1500, max: 2200 },
  comparison: { label: "Comparison", min: 1800, max: 2500 },
  report: { label: "Industry report", min: 2000, max: 3000 },
  guide: { label: "Ultimate guide", min: 2500, max: 3500 },
  sponsored: { label: "Sponsored", min: 1000, max: 1500 },
};

export function defaultFormat(articleType: string, isPillar: boolean): ArticleFormat {
  if (articleType === "SPONSORED") return "sponsored";
  if (isPillar) return "guide";
  return "howto";
}

/** A focus keyword already given to another article. */
export type UsedKeyword = { articleId: string; title: string; keyword: string };

export type SeoInput = {
  language: "en" | "hi";
  /** The <title> Google shows: the meta title, or the article title in the site's title format. */
  seoTitle: string;
  /** The description Google shows: the meta description, or the summary. */
  metaDescription: string;
  slug: string;
  /** Article text (markdown). */
  content: string;
  focusKeyword: string;
  secondaryKeywords: string;
  imageUrl: string;
  imageAlt: string;
  takeawayCount: number;
  faqCount: number;
  siteHost: string;
  format: ArticleFormat;
  /** Title of another article that already has this focus keyword, if any. */
  keywordUsedBy?: string | null;
};

const POWER_WORDS_EN = [
  "best", "ultimate", "complete", "essential", "proven", "easy", "simple", "step-by-step", "free", "new", "top",
  "secret", "secrets", "powerful", "quick", "fast", "expert", "definitive", "mistakes", "avoid", "must", "exclusive",
  "critical", "guide", "checklist", "tips", "hacks", "smart", "save", "boost", "instant", "effortless", "surprising",
  "honest", "real", "official", "latest", "beginner", "beginners",
];
// Stored without the nukta (see `norm`), so ज़रूरी and जरूरी both match.
const POWER_WORDS_HI = [
  "बेहतरीन", "आसान", "पूरी", "पूरा", "संपूर्ण", "जरूरी", "नया", "नई", "नए", "टॉप", "बेस्ट", "गाइड", "सीक्रेट", "राज",
  "तरीके", "तरीका", "फ्री", "मुफ्त", "जबरदस्त", "सबसे", "गलतियां", "गलतियाँ", "टिप्स", "तुरंत", "असली", "कमाल", "नंबर",
];

const LONG_PARAGRAPH_WORDS = 120;
const LONG_SENTENCE_WORDS = 25;

/** Lower-cased, single-spaced, Unicode-normalised text; the Devanagari nukta is dropped so spellings with and without it match. */
function norm(text: string) {
  return text.normalize("NFC").replace(/़/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Matches the keyword as whole words (not "ai" inside "said"), also across Hindi vowel signs. */
function keywordPattern(keyword: string) {
  const words = norm(keyword).split(" ").map(escapeRegExp).join("[\\s-]+");
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${words}(?![\\p{L}\\p{M}\\p{N}])`, "gu");
}

/** Normalised focus keyword, for comparing keywords of different articles. */
export function keywordKey(keyword: string) {
  return norm(keyword);
}

/** The other article (by title) that already uses this focus keyword, if any. */
export function findKeywordOwner(keyword: string, used: UsedKeyword[], currentId?: string): string | null {
  const key = keywordKey(keyword);
  if (!key) return null;
  return used.find((u) => u.articleId !== currentId && keywordKey(u.keyword) === key)?.title ?? null;
}

/** Markdown reduced to the words a reader sees. */
function toPlain(markdown: string) {
  return markdown
    .replace(/`[^`\n]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_~|]/g, " ");
}

function wordsOf(text: string) {
  return text.split(/\s+/).filter(Boolean);
}

function round(value: number, digits = 1) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function scoreRating(score: number): "good" | "ok" | "poor" {
  if (score >= 80) return "good";
  if (score >= 50) return "ok";
  return "poor";
}

export function analyzeSeo(input: SeoInput): SeoAnalysis {
  const checks: SeoCheck[] = [];
  const add = (check: SeoCheck) => checks.push(check);

  const kw = input.focusKeyword.trim();
  const kwShown = `“${kw}”`;
  const pattern = kw ? keywordPattern(kw) : null;
  const has = (text: string) => Boolean(pattern) && norm(text).search(pattern!) !== -1;
  const count = (text: string) => (pattern ? (norm(text).match(pattern) ?? []).length : 0);
  const needKeyword = "Set a focus keyword first (Editorial framework card).";

  const noCode = input.content.replace(/```[\s\S]*?```/g, "\n");
  const plain = toPlain(noCode);
  const words = wordsOf(plain);
  const wordCount = countWords(input.content);
  const headings = [...noCode.matchAll(/^\s{0,3}#{2,6}\s+(.+)$/gm)].map((m) => m[1]);
  const h2Count = (noCode.match(/^\s{0,3}##\s+\S/gm) ?? []).length;
  const h1InText = /^\s{0,3}#\s+\S/m.test(noCode);
  const contentImages = [...noCode.matchAll(/!\[([^\]]*)\]\(([^)]*)\)/g)].map((m) => m[1].trim());
  const links = countLinks(input.content, input.siteHost);
  const seoTitle = input.seoTitle.trim();
  const description = input.metaDescription.trim();
  const slug = input.slug.trim().toLowerCase();

  /* ---------------- Basic SEO ---------------- */

  add(
    kw
      ? { id: "kw-set", group: "basic", weight: 8, status: "pass", text: `Focus keyword: ${kwShown}` }
      : {
          id: "kw-set",
          group: "basic",
          weight: 8,
          status: "fail",
          text: "No focus keyword set",
          hint: "Write the one search this article should rank for in the Editorial framework card.",
        },
  );

  add({
    id: "kw-title",
    group: "basic",
    weight: 8,
    status: has(seoTitle) ? "pass" : "fail",
    text: has(seoTitle) ? "Focus keyword is in the SEO title" : "Focus keyword is not in the SEO title",
    hint: kw ? `Put ${kwShown} in the article title, or in the Meta title of the SEO card.` : needKeyword,
  });

  add({
    id: "kw-description",
    group: "basic",
    weight: 5,
    status: has(description) ? "pass" : "fail",
    text: has(description) ? "Focus keyword is in the meta description" : "Focus keyword is not in the meta description",
    hint: kw ? `Use ${kwShown} in the summary, or in the Meta description of the SEO card.` : needKeyword,
  });

  // The slug is shared by both languages and written in English letters.
  const latinKeyword = /^[\x20-\x7E]+$/.test(kw);
  const slugKeyword = kw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (kw && !latinKeyword) {
    add({
      id: "kw-slug",
      group: "basic",
      weight: 5,
      status: "na",
      text: "URL check skipped: the URL is in English letters, the keyword is not",
    });
  } else {
    const ok = Boolean(slugKeyword) && slug.includes(slugKeyword);
    add({
      id: "kw-slug",
      group: "basic",
      weight: 5,
      status: ok ? "pass" : "fail",
      text: ok ? "Focus keyword is in the URL" : "Focus keyword is not in the URL",
      hint: kw ? `Use a URL slug that contains “${slugKeyword}”.` : needKeyword,
    });
  }

  const introLength = Math.max(100, Math.ceil(words.length * 0.1));
  const intro = words.slice(0, introLength).join(" ");
  add({
    id: "kw-intro",
    group: "basic",
    weight: 5,
    status: has(intro) ? "pass" : "fail",
    text: has(intro) ? "Focus keyword appears at the start of the article" : "Focus keyword is not at the start of the article",
    hint: kw ? `Use ${kwShown} in the first paragraph (first ${introLength} words).` : needKeyword,
  });

  add({
    id: "kw-content",
    group: "basic",
    weight: 5,
    status: has(plain) ? "pass" : "fail",
    text: has(plain) ? "Focus keyword is used in the content" : "Focus keyword is not used in the content",
    hint: kw ? `Use ${kwShown} naturally in the text.` : needKeyword,
  });

  const format = ARTICLE_FORMATS[input.format];
  const lengthStatus: CheckStatus =
    wordCount >= format.min * 0.85 ? "pass" : wordCount >= format.min * 0.5 ? "warn" : "fail";
  add({
    id: "length",
    group: "basic",
    weight: 8,
    status: lengthStatus,
    text: `Content length: ${wordCount.toLocaleString("en-IN")} words (${format.label}: ${format.min.toLocaleString("en-IN")}–${format.max.toLocaleString("en-IN")})`,
    hint: `Aim for about ${format.min.toLocaleString("en-IN")} words, or pick the right article format above. A complete answer matters more than the count.`,
  });

  const dLength = description.length;
  add({
    id: "description-length",
    group: "basic",
    weight: 4,
    status: dLength === 0 ? "fail" : dLength >= 120 && dLength <= 160 ? "pass" : "warn",
    text: `Meta description length: ${dLength} characters`,
    hint:
      dLength === 0
        ? "Write a summary, or a Meta description in the SEO card."
        : dLength < 120
          ? "Make it 120–160 characters so it fills the Google result."
          : "Keep it under 160 characters; Google cuts off the rest.",
  });

  /* ---------------- Additional ---------------- */

  const inHeadings = headings.some((h) => has(toPlain(h)));
  add({
    id: "kw-headings",
    group: "additional",
    weight: 4,
    status: inHeadings ? "pass" : "fail",
    text: inHeadings ? "Focus keyword is in a subheading" : "Focus keyword is not in any subheading (H2/H3)",
    hint: kw ? `Use ${kwShown} in at least one ## or ### heading.` : needKeyword,
  });

  const kwCount = count(plain);
  const density = words.length ? (kwCount / words.length) * 100 : 0;
  add({
    id: "density",
    group: "additional",
    weight: 4,
    status: !kw || kwCount === 0 ? "fail" : density > 3.5 ? "fail" : density < 0.5 || density > 2.5 ? "warn" : "pass",
    text: kw
      ? `Keyword density: ${round(density, 2)}% (used ${kwCount} ${kwCount === 1 ? "time" : "times"})`
      : "Keyword density",
    hint: !kw
      ? needKeyword
      : density > 2.5
        ? "Used too often; this reads like keyword stuffing. Use synonyms in some places."
        : "Aim for 0.5–2.5%: use the keyword a few more times where it reads naturally.",
  });

  const featuredAlt = input.imageUrl ? input.imageAlt.trim() : "";
  const allAlts = [...(input.imageUrl ? [featuredAlt] : []), ...contentImages];
  const kwInAlt = allAlts.some((alt) => has(alt));
  add({
    id: "kw-alt",
    group: "additional",
    weight: 2,
    status: !kw ? "fail" : kwInAlt ? "pass" : "warn",
    text: kwInAlt ? "An image's alt text contains the focus keyword" : "No image alt text contains the focus keyword",
    hint: kw ? `Describe one image with words that include ${kwShown}.` : needKeyword,
  });

  add({
    id: "image",
    group: "additional",
    weight: 3,
    status: input.imageUrl ? "pass" : "fail",
    text: input.imageUrl ? "Featured image is set" : "No featured image",
    hint: "Upload a cover image in the Cover card.",
  });

  const missingAlt = (input.imageUrl && !featuredAlt ? 1 : 0) + contentImages.filter((alt) => !alt).length;
  add(
    allAlts.length === 0
      ? { id: "alt", group: "additional", weight: 3, status: "na", text: "No images to check for alt text" }
      : {
          id: "alt",
          group: "additional",
          weight: 3,
          status: missingAlt ? "fail" : "pass",
          text: missingAlt ? `${missingAlt} image${missingAlt === 1 ? "" : "s"} without alt text` : "Every image has alt text",
          hint: "Describe each image: the cover's alt text in the Cover card, and ![description](url) in the text.",
        },
  );

  add({
    id: "internal-links",
    group: "additional",
    weight: 4,
    status: links.internal === 0 ? "fail" : links.internal >= 3 && links.internal <= 8 ? "pass" : "warn",
    text: `Internal links: ${links.internal}`,
    hint:
      links.internal > 8
        ? "That's a lot; keep the 3–8 most useful links to other articles."
        : "Link to 3–5 related articles on this site, e.g. [text](/en/articles/slug).",
  });

  add({
    id: "external-links",
    group: "additional",
    weight: 3,
    status: links.external >= 1 ? "pass" : "fail",
    text: `Links to other websites: ${links.external}`,
    hint: "Link to at least one authoritative source (official docs, a study, the original news).",
  });

  add({
    id: "slug-length",
    group: "additional",
    weight: 2,
    status: !slug ? "fail" : slug.length <= 75 ? "pass" : slug.length <= 100 ? "warn" : "fail",
    text: `URL slug length: ${slug.length} characters`,
    hint: "Keep the slug short (up to 75 characters): the keyword and a few words.",
  });

  if (kw) {
    add({
      id: "kw-unique",
      group: "additional",
      weight: 3,
      status: input.keywordUsedBy ? "fail" : "pass",
      text: input.keywordUsedBy
        ? `Focus keyword already used by “${input.keywordUsedBy}”`
        : "Focus keyword not used by any other article",
      hint: "Two articles with the same keyword compete with each other in Google. Pick a different or more specific keyword.",
    });
  } else {
    add({ id: "kw-unique", group: "additional", weight: 3, status: "na", text: "Unique focus keyword (set one first)" });
  }

  add({
    id: "secondary-keywords",
    group: "additional",
    weight: 1,
    status: input.secondaryKeywords.trim() ? "pass" : "warn",
    text: input.secondaryKeywords.trim() ? "Secondary keywords set" : "No secondary keywords",
    hint: "Add a few related searches in the Keywords field of the SEO card.",
  });

  const t = input.takeawayCount;
  add({
    id: "takeaways",
    group: "additional",
    weight: 2,
    status: t === 0 ? "fail" : t >= 4 && t <= 6 ? "pass" : "warn",
    text: `Key takeaways: ${t}`,
    hint: "Add 4–6 key takeaways, one per line, in the Editorial framework card.",
  });

  const f = input.faqCount;
  add({
    id: "faq",
    group: "additional",
    weight: 2,
    status: f === 0 ? "fail" : f >= 5 && f <= 8 ? "pass" : "warn",
    text: `FAQs: ${f}`,
    hint: "Add 5–8 questions people really search for; Google can show them in results.",
  });

  /* ---------------- Title readability ---------------- */

  const tLength = seoTitle.length;
  add({
    id: "title-length",
    group: "title",
    weight: 5,
    status: tLength === 0 ? "fail" : tLength >= 30 && tLength <= 60 ? "pass" : "warn",
    text: `SEO title length: ${tLength} characters`,
    hint:
      tLength === 0
        ? "Write the article title."
        : tLength < 30
          ? "A bit short: say more about what the reader gets (30–60 characters)."
          : "Over 60 characters gets cut off in Google. Shorten the title, or write a shorter Meta title in the SEO card.",
  });

  const titleIndex = pattern ? norm(seoTitle).search(pattern) : -1;
  const atStart = titleIndex !== -1 && titleIndex <= norm(seoTitle).length * 0.5;
  add({
    id: "kw-title-start",
    group: "title",
    weight: 3,
    status: !kw || titleIndex === -1 ? "fail" : atStart ? "pass" : "warn",
    text: atStart ? "Focus keyword is near the start of the SEO title" : "Focus keyword is not near the start of the SEO title",
    hint: kw ? `Move ${kwShown} into the first half of the title.` : needKeyword,
  });

  const hasNumber = /[0-9०-९]/.test(seoTitle);
  add({
    id: "title-number",
    group: "title",
    weight: 2,
    status: hasNumber ? "pass" : "warn",
    text: hasNumber ? "SEO title contains a number" : "SEO title has no number",
    hint: "Titles with a number get more clicks, e.g. “7 ways…” or “… in 2026”.",
  });

  const titleWords = new Set(norm(seoTitle).split(new RegExp("[^\\p{L}\\p{M}\\p{N}-]+", "u")).filter(Boolean));
  const powerList = input.language === "hi" ? [...POWER_WORDS_HI, ...POWER_WORDS_EN] : POWER_WORDS_EN;
  const powerWord = powerList.find((w) => titleWords.has(w));
  add({
    id: "title-power-word",
    group: "title",
    weight: 2,
    status: powerWord ? "pass" : "warn",
    text: powerWord ? `SEO title uses a power word (“${powerWord}”)` : "SEO title has no power word",
    hint:
      input.language === "hi"
        ? "Words like आसान, पूरी गाइड, जरूरी, सबसे, बेस्ट make the title more clickable."
        : "Words like complete, easy, proven, best, mistakes make the title more clickable.",
  });

  /* ---------------- Content readability ---------------- */

  add({
    id: "h1",
    group: "content",
    weight: 3,
    status: h1InText ? "fail" : "pass",
    text: h1InText ? "The text has its own H1 (# heading)" : "No extra H1 in the text",
    hint: "The title is the page's only H1. Use ## for sections and ### below them.",
  });

  add({
    id: "h2",
    group: "content",
    weight: 3,
    status: h2Count === 0 ? "fail" : h2Count >= 3 ? "pass" : "warn",
    text: `Section headings (H2): ${h2Count}`,
    hint: "Split the article into at least 3 sections with ## headings.",
  });

  const blocks = noCode
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const prose = blocks.filter((b) => !/^(#{1,6}\s|[|>]|[-*+]\s|\d+[.)]\s|!\[)/.test(b));
  const longParagraphs = prose.filter((b) => countWords(b) > LONG_PARAGRAPH_WORDS).length;
  add(
    prose.length === 0
      ? { id: "paragraphs", group: "content", weight: 3, status: "na", text: "No paragraphs to check yet" }
      : {
          id: "paragraphs",
          group: "content",
          weight: 3,
          status: longParagraphs ? "warn" : "pass",
          text: longParagraphs
            ? `${longParagraphs} paragraph${longParagraphs === 1 ? " is" : "s are"} over ${LONG_PARAGRAPH_WORDS} words`
            : "Paragraphs are short and easy to read",
          hint: "Break long paragraphs up; 2–4 sentences each reads best on a phone.",
        },
  );

  const sentences = prose
    .flatMap((b) => toPlain(b).split(/[.!?।॥]+\s+/))
    .map((s) => wordsOf(s).length)
    .filter((n) => n > 0);
  const longSentences = sentences.filter((n) => n > LONG_SENTENCE_WORDS).length;
  const longShare = sentences.length ? longSentences / sentences.length : 0;
  add(
    sentences.length < 3
      ? { id: "sentences", group: "content", weight: 2, status: "na", text: "Too few sentences to check yet" }
      : {
          id: "sentences",
          group: "content",
          weight: 2,
          status: longShare <= 0.25 ? "pass" : "warn",
          text: `${Math.round(longShare * 100)}% of sentences are over ${LONG_SENTENCE_WORDS} words`,
          hint: "Keep most sentences short (under 25 words); split the long ones.",
        },
  );

  const hasMedia = contentImages.length > 0 || /youtube\.com|youtu\.be|vimeo\.com/i.test(input.content);
  add({
    id: "media",
    group: "content",
    weight: 2,
    status: hasMedia ? "pass" : "warn",
    text: hasMedia ? "The text has images or video" : "No images or video in the text",
    hint: "Add a screenshot, diagram or video inside the text (🖼️ Image in the toolbar).",
  });

  /* ---------------- Score ---------------- */

  let total = 0;
  let earned = 0;
  const counts = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) {
    if (check.status === "na") continue;
    total += check.weight;
    counts[check.status]++;
    if (check.status === "pass") earned += check.weight;
    else if (check.status === "warn") earned += check.weight / 2;
  }
  return { score: total ? Math.round((earned / total) * 100) : 0, checks, counts };
}
