"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createArticle, updateArticle } from "@/actions/articles";
import { clearDraft, draftKey, readDraft, saveFailureMessage, writeDraft } from "./article-draft";
import { uploadArticleImage } from "@/actions/upload";
import { ArticleContent } from "@/components/article/ArticleContent";
import { SeoFields } from "@/components/admin/SeoFields";
import type { Locale } from "@/i18n/config";
import { emptySeoFields, type SeoFieldsValue } from "@/lib/seo/validate";
import { analyzeSeo, defaultFormat, findKeywordOwner, type ArticleFormat, type UsedKeyword } from "@/lib/seo/score";
import type { FaqItem, ResourceLink } from "@/lib/article-extras";
import { CoverImageUploader } from "./CoverImageUploader";
import {
  ArticleTypeCard,
  ClusterCard,
  DownloadsCard,
  FrameworkFields,
  ListingsCard,
  PublishDateField,
  toLocalInput,
} from "./EditorialPanels";
import { SeoScoreBadges, SeoScorePanel } from "./SeoScore";
import type { ArticleStatus } from "@/generated/prisma";

/** Editorial-framework extras of one language. */
type FrameworkText = { focusKeyword: string; takeaways: string; faq: FaqItem[] };

type ArticleData = {
  id?: string;
  title: string;
  slug: string;
  topicSlug: string;
  authorId?: string | null;
  description?: string | null;
  content?: string | null;
  readTime?: number;
  featured?: boolean;
  editorsPick?: boolean;
  trending?: boolean;
  status?: ArticleStatus;
  coverPattern?: string | null;
  coverTones?: string | null;
  coverIcon?: string | null;
  imageUrl?: string | null;
  imageAlt?: string | null;
  /** ISO date-time. */
  publishedAt?: string | null;
  articleType?: string;
  sponsorName?: string | null;
  sponsorUrl?: string | null;
  isPillar?: boolean;
  pillarSlug?: string | null;
  relatedListings?: string[];
  resources?: ResourceLink[];
  /** Focus keyword, takeaways and FAQs per language. */
  framework?: Record<Locale, FrameworkText>;
  /** Hindi version; empty title means the article has none. */
  hi?: { title: string; description?: string | null; content?: string | null } | null;
  /** SEO overrides per language. */
  seo?: Record<Locale, SeoFieldsValue>;
};

const emptyFramework: FrameworkText = { focusKeyword: "", takeaways: "", faq: [] };

type EditorLanguage = "en" | "hi";

type Option = {
  value: string;
  label: string;
};

type ArticleFormProps = {
  initialData?: ArticleData;
  topics: Option[];
  authors: Option[];
  /** Pillar guides a supporting article can belong to (slug → title). */
  pillars: Option[];
  /** Approved directory listings (slug → name). */
  listings: Option[];
  /** Focus keywords of all articles, so the SEO score can flag a keyword used twice. */
  usedKeywords: UsedKeyword[];
  /** Site URL and title formats, for the SEO previews. */
  seoContext: { siteUrl: string; titleTemplate: Record<Locale, string> };
};

/** Everything the editor lets you change: what a browser draft keeps. */
type FormValues = {
  title: string;
  slug: string;
  slugManuallyEdited: boolean;
  topicSlug: string;
  authorId: string;
  description: string;
  content: string;
  readTime: number;
  featured: boolean;
  editorsPick: boolean;
  trending: boolean;
  status: ArticleStatus;
  /** Local date-time, as the picker shows it. */
  publishedAt: string;
  articleType: string;
  sponsorName: string;
  sponsorUrl: string;
  isPillar: boolean;
  pillarSlug: string;
  relatedListings: string[];
  resources: ResourceLink[];
  framework: Record<Locale, FrameworkText>;
  hiTitle: string;
  hiDescription: string;
  hiContent: string;
  seo: Record<Locale, SeoFieldsValue>;
  coverPattern: string;
  coverTones: string;
  coverIcon: string;
  imageUrl: string;
  imageAlt: string;
};

/** The form as stored on the server (or empty, for a new story). */
function savedValues({ initialData, topics, authors }: ArticleFormProps): FormValues {
  return {
    title: initialData?.title || "",
    slug: initialData?.slug || "",
    slugManuallyEdited: Boolean(initialData?.slug),
    topicSlug: initialData?.topicSlug || topics[0]?.value || "",
    authorId: initialData?.authorId || authors[0]?.value || "",
    description: initialData?.description || "",
    content: initialData?.content || "",
    readTime: initialData?.readTime || 5,
    featured: initialData?.featured || false,
    editorsPick: initialData?.editorsPick || false,
    trending: initialData?.trending || false,
    status: initialData?.status || "PUBLISHED",
    publishedAt: toLocalInput(initialData?.publishedAt),
    articleType: initialData?.articleType || "EDITORIAL",
    sponsorName: initialData?.sponsorName || "",
    sponsorUrl: initialData?.sponsorUrl || "",
    isPillar: initialData?.isPillar || false,
    pillarSlug: initialData?.pillarSlug || "",
    relatedListings: initialData?.relatedListings || [],
    resources: initialData?.resources || [],
    framework: initialData?.framework ?? { en: emptyFramework, hi: emptyFramework },
    hiTitle: initialData?.hi?.title || "",
    hiDescription: initialData?.hi?.description || "",
    hiContent: initialData?.hi?.content || "",
    seo: initialData?.seo ?? { en: emptySeoFields, hi: emptySeoFields },
    coverPattern: initialData?.coverPattern || "orbit",
    coverTones: initialData?.coverTones || JSON.stringify(["accent-secondary", "pink"]),
    coverIcon: initialData?.coverIcon || "sparkles",
    imageUrl: initialData?.imageUrl || "",
    imageAlt: initialData?.imageAlt || "",
  };
}

const subscribeToNothing = () => () => {};

/**
 * The article editor. It runs in the browser only, so it can bring back the
 * unsaved changes kept there (see article-draft.ts) the moment it opens.
 */
export function ArticleForm(props: ArticleFormProps) {
  const inBrowser = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  // Discarding a draft opens a fresh editor on the saved version.
  const [session, setSession] = useState(0);

  if (!inBrowser) {
    return <p className="py-24 text-center text-xs text-text-muted">Opening the editor…</p>;
  }
  return (
    <ArticleEditor
      key={session}
      {...props}
      onDiscardDraft={() => {
        clearDraft(draftKey(props.initialData?.id));
        setSession((n) => n + 1);
      }}
    />
  );
}

function ArticleEditor({
  onDiscardDraft,
  ...props
}: ArticleFormProps & { onDiscardDraft: () => void }) {
  const { initialData, pillars, listings, topics, authors, seoContext, usedKeywords } = props;
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isEditing = Boolean(initialData?.id);
  const storageKey = draftKey(initialData?.id);

  // The saved version, and any unsaved changes this browser kept from last time.
  const [baselineJson, setBaselineJson] = useState(() => JSON.stringify(savedValues(props)));
  const [restored, setRestored] = useState(() => {
    const draft = readDraft<FormValues>(storageKey);
    if (!draft || JSON.stringify(draft.values) === baselineJson) return null;
    // Fields added to the editor after the draft was kept start from the saved version.
    return { savedAt: draft.savedAt, values: { ...savedValues(props), ...draft.values } };
  });
  const [start] = useState(() => restored?.values ?? savedValues(props));

  const [title, setTitle] = useState(start.title);
  const [slug, setSlug] = useState(start.slug);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(start.slugManuallyEdited);
  const [topicSlug, setTopicSlug] = useState(start.topicSlug);
  const [authorId, setAuthorId] = useState(start.authorId);
  const [description, setDescription] = useState(start.description);
  const [content, setContent] = useState(start.content);
  const [readTime, setReadTime] = useState(start.readTime);
  const [featured, setFeatured] = useState(start.featured);
  const [editorsPick, setEditorsPick] = useState(start.editorsPick);
  const [trending, setTrending] = useState(start.trending);
  const [status, setStatus] = useState<ArticleStatus>(start.status);
  const [activeTab, setActiveTab] = useState<"write" | "preview">("write");
  const [publishedAt, setPublishedAt] = useState(start.publishedAt);
  const [articleType, setArticleType] = useState(start.articleType);
  const [sponsorName, setSponsorName] = useState(start.sponsorName);
  const [sponsorUrl, setSponsorUrl] = useState(start.sponsorUrl);
  const [isPillar, setIsPillar] = useState(start.isPillar);
  const [pillarSlug, setPillarSlug] = useState(start.pillarSlug);
  const [relatedListings, setRelatedListings] = useState<string[]>(start.relatedListings);
  const [resources, setResources] = useState<ResourceLink[]>(start.resources);
  const [framework, setFramework] = useState<Record<Locale, FrameworkText>>(start.framework);

  // Hindi version. Title, summary and content fields edit whichever language is active.
  const [language, setLanguage] = useState<EditorLanguage>("en");
  const [hiTitle, setHiTitle] = useState(start.hiTitle);
  const [hiDescription, setHiDescription] = useState(start.hiDescription);
  const [hiContent, setHiContent] = useState(start.hiContent);
  const editorContent = language === "en" ? content : hiContent;
  const setEditorContent = language === "en" ? setContent : setHiContent;

  // SEO overrides per language; the SEO card follows the same language switch.
  const [seo, setSeo] = useState<Record<Locale, SeoFieldsValue>>(start.seo);

  // Cover styling states
  const [coverPattern, setCoverPattern] = useState(start.coverPattern);
  const [coverTones, setCoverTones] = useState(start.coverTones);
  const [coverIcon, setCoverIcon] = useState(start.coverIcon);
  const [imageUrl, setImageUrl] = useState(start.imageUrl);
  const [imageAlt, setImageAlt] = useState(start.imageAlt);

  // Live SEO score of each language (RankMath-style; rules in src/lib/seo/score.ts).
  // The article format only sets the length target, so it is not saved.
  const [articleFormat, setArticleFormat] = useState<ArticleFormat>(() => defaultFormat(start.articleType, start.isPillar));
  const siteHost = (() => {
    try {
      return new URL(seoContext.siteUrl).host;
    } catch {
      return "";
    }
  })();
  const seoAnalysis = (code: Locale) => {
    const articleTitle = code === "en" ? title : hiTitle || title;
    const keyword = framework[code].focusKeyword;
    return analyzeSeo({
      language: code,
      // What Google shows: the meta title as written, or the title in the site's title format.
      seoTitle: seo[code].metaTitle || (articleTitle ? seoContext.titleTemplate[code].replace("%s", articleTitle) : ""),
      metaDescription: seo[code].metaDescription || (code === "en" ? description : hiDescription || description),
      slug,
      content: code === "en" ? content : hiContent,
      focusKeyword: keyword,
      secondaryKeywords: seo[code].keywords,
      imageUrl,
      imageAlt,
      takeawayCount: framework[code].takeaways.split("\n").filter((l) => l.trim()).length,
      faqCount: framework[code].faq.filter((f) => f.q.trim() && f.a.trim()).length,
      siteHost,
      format: articleFormat,
      keywordUsedBy: findKeywordOwner(keyword, usedKeywords, initialData?.id),
    });
  };
  const seoScores = { en: seoAnalysis("en"), hi: seoAnalysis("hi") };
  const hasHindi = Boolean(hiTitle.trim());

  /** Opens the SEO score card of one language. */
  function showSeoScore(code: EditorLanguage) {
    setLanguage(code);
    window.requestAnimationFrame(() =>
      document.getElementById("seo-score")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  const values: FormValues = {
    title,
    slug,
    slugManuallyEdited,
    topicSlug,
    authorId,
    description,
    content,
    readTime,
    featured,
    editorsPick,
    trending,
    status,
    publishedAt,
    articleType,
    sponsorName,
    sponsorUrl,
    isPillar,
    pillarSlug,
    relatedListings,
    resources,
    framework,
    hiTitle,
    hiDescription,
    hiContent,
    seo,
    coverPattern,
    coverTones,
    coverIcon,
    imageUrl,
    imageAlt,
  };
  const valuesJson = JSON.stringify(values);
  const unsaved = valuesJson !== baselineJson;

  // Keep unsaved changes in this browser: shortly after each edit, and right
  // away when the page is closed or refreshed. Matching the saved version again
  // drops the draft.
  useEffect(() => {
    if (!unsaved) {
      clearDraft(storageKey);
      return;
    }
    const keep = () => writeDraft(storageKey, valuesJson);
    const timer = window.setTimeout(keep, 400);
    window.addEventListener("pagehide", keep);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", keep);
    };
  }, [unsaved, storageKey, valuesJson]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  function toSlug(text: string) {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function handleTitleChange(newTitle: string) {
    setTitle(newTitle);
    if (!slugManuallyEdited && !isEditing) {
      setSlug(toSlug(newTitle));
    }
  }

  function generateSlug() {
    if (!title) return;
    const generated = toSlug(title);
    setSlug(generated);
    setSlugManuallyEdited(false);
  }

  function insertFormatting(prefix: string, suffix: string = "") {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = editorContent.substring(start, end);
    const replacement = `${prefix}${selected || "text"}${suffix}`;

    const newContent = editorContent.substring(0, start) + replacement + editorContent.substring(end);
    setEditorContent(newContent);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + replacement.length - suffix.length);
    }, 0);
  }

  const [uploadingInline, setUploadingInline] = useState(false);
  const inlineFileInputRef = useRef<HTMLInputElement>(null);

  async function handleInlineUpload(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (PNG, JPG, WebP, etc.).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("Image size exceeds 10MB limit.");
      return;
    }

    // Uploads finish later; keep writing to the language that started them.
    const setTarget = setEditorContent;
    const textarea = textareaRef.current;
    const start = textarea ? textarea.selectionStart : editorContent.length;
    const end = textarea ? textarea.selectionEnd : editorContent.length;

    const cleanName = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
    const placeholder = `\n\n![Uploading ${cleanName}...]()\n\n`;

    const contentWithPlaceholder =
      editorContent.substring(0, start) + placeholder + editorContent.substring(end);
    setTarget(contentWithPlaceholder);

    setUploadingInline(true);
    setError(null);
    setUploadNotice(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await uploadArticleImage(formData);
      if (res.success && res.url) {
        const finalMarkdown = `\n\n![${cleanName}](${res.url})\n\n`;
        setTarget((prev) => prev.replace(placeholder, finalMarkdown));
        setUploadNotice(`Image "${cleanName}" uploaded to Cloudinary! Click "Save Changes" to publish it live.`);
      } else {
        setError(res.error || "Failed to upload image to Cloudinary.");
        setTarget((prev) => prev.replace(placeholder, ""));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Image upload failed.");
      setTarget((prev) => prev.replace(placeholder, ""));
    } finally {
      setUploadingInline(false);
    }
  }

  function handleEditorPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          handleInlineUpload(file);
          return;
        }
      }
    }
  }

  function handleEditorDrop(e: React.DragEvent<HTMLTextAreaElement>) {
    const files = e.dataTransfer?.files;
    if (files && files[0] && files[0].type.startsWith("image/")) {
      e.preventDefault();
      handleInlineUpload(files[0]);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const payload = {
      title,
      slug,
      topicSlug,
      authorId,
      description,
      content,
      readTime: Number(readTime),
      featured,
      editorsPick,
      trending,
      status,
      coverPattern,
      coverTones,
      coverIcon,
      imageUrl: imageUrl || undefined,
      imageAlt: imageAlt || undefined,
      // The picker shows local time; the server stores the exact moment.
      publishedAt: publishedAt ? new Date(publishedAt).toISOString() : null,
      articleType: articleType as "EDITORIAL" | "GUEST" | "SPONSORED",
      sponsorName,
      sponsorUrl,
      isPillar,
      pillarSlug,
      relatedListings,
      resources,
      focusKeyword: framework.en.focusKeyword,
      takeaways: framework.en.takeaways,
      faq: framework.en.faq,
      hi: {
        title: hiTitle,
        description: hiDescription,
        content: hiContent,
        focusKeyword: framework.hi.focusKeyword,
        takeaways: framework.hi.takeaways,
        faq: framework.hi.faq,
      },
      seo,
    };

    // What was sent: once saved, it is the new saved version and its draft goes.
    const sentJson = valuesJson;
    try {
      if (isEditing && initialData?.id) {
        const res = await updateArticle(initialData.id, payload);
        if (!res.success) {
          setError(`${res.error || "Failed to update article"}. Your changes are kept in this browser.`);
          setLoading(false);
          return;
        }
        clearDraft(storageKey);
        setBaselineJson(sentJson);
        setRestored(null);
        setSaveSuccess(true);
        setUploadNotice(null);
        setLoading(false);
        router.refresh();
      } else {
        const res = await createArticle(payload);
        if (!res.success) {
          setError(`${res.error || "Failed to create article"}. Your changes are kept in this browser.`);
          setLoading(false);
          return;
        }
        clearDraft(storageKey);
        setBaselineJson(sentJson);
        router.push("/admin/articles");
        router.refresh();
      }
    } catch (err) {
      // The request itself failed (no answer from the action), e.g. an expired login or a new deployment.
      console.error("Saving the article failed:", err);
      setError(saveFailureMessage(err));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Top Action Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/articles"
              className="text-xs font-semibold text-text-muted hover:text-text-primary"
            >
              ← Back to articles list
            </Link>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-text-primary">
            {isEditing ? `Edit Story: ${initialData?.title}` : "Create New Story"}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {isEditing && slug && (
            <Link
              href={`/${language}/articles/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-text-primary shadow-xs transition-colors hover:border-primary/40 hover:text-text-primary"
            >
              👁️ View Live ↗
            </Link>
          )}
          <Link
            href="/admin/articles"
            className="inline-flex h-10 items-center rounded-xl border border-border px-4 py-2 text-xs font-semibold text-text-secondary hover:bg-background"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-surface-elevated shadow-xs transition-colors hover:bg-primary-hover disabled:opacity-60"
          >
            {loading ? "Saving..." : isEditing ? "Save Changes" : "Publish Article"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-error/30 bg-error/10 p-4 text-xs font-medium text-error">
          {error}
        </div>
      )}

      {restored && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/10 p-4 text-xs font-medium text-accent">
          <span>
            ↺ Your unsaved changes from {new Date(restored.savedAt).toLocaleString()} were brought back. They are
            kept in this browser until you {isEditing ? "save" : "publish"}.
          </span>
          <button
            type="button"
            onClick={() => {
              const question = isEditing
                ? "Discard the unsaved changes and go back to the saved version of this article?"
                : "Discard this unsaved story and start empty?";
              if (window.confirm(question)) onDiscardDraft();
            }}
            className="font-bold underline hover:opacity-80"
          >
            Discard them
          </button>
        </div>
      )}

      {saveSuccess && !unsaved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/10 p-4 text-xs font-medium text-success">
          <span className="flex items-center gap-2">
            ✓ Changes saved successfully! Article is updated live.
          </span>
          {isEditing && slug && (
            <Link
              href={`/${language}/articles/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold underline hover:opacity-80"
            >
              Open Live Public Story ↗
            </Link>
          )}
        </div>
      )}

      {/* Main Form Layout */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column (2 Cols): Metadata, Excerpt, Markdown Editor */}
        <div className="space-y-5 lg:col-span-2">
          {/* Language switch: the title, summary and content fields below edit this language. */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface-elevated px-6 py-4 shadow-2xs">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-text-primary">Article Language</p>
              <p className="mt-0.5 text-[11px] text-text-muted">
                {language === "en"
                  ? "English is required and appears at /en."
                  : "Optional. Leave the Hindi title empty and /hi shows the English article with a note."}
              </p>
            </div>
            <div role="tablist" aria-label="Article language" className="flex gap-1 rounded-lg border border-border bg-background p-1">
              {(["en", "hi"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  role="tab"
                  aria-selected={language === code}
                  onClick={() => setLanguage(code)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    language === code
                      ? "bg-surface-elevated text-primary shadow-2xs"
                      : "text-text-muted hover:text-text-primary"
                  }`}
                >
                  {code === "en" ? "English" : "हिंदी"}
                  {code === "hi" && hiTitle.trim() ? " ✓" : ""}
                </button>
              ))}
            </div>
          </div>

          {/* Title & Slug */}
          <div className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-text-primary">
                {language === "en" ? "Article Title" : "Hindi Title"}
              </label>
              {language === "en" ? (
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="e.g. Next.js 16 Architecture Best Practices"
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base font-semibold text-text-primary focus:border-primary focus:outline-none"
                />
              ) : (
                <input
                  type="text"
                  lang="hi"
                  value={hiTitle}
                  onChange={(e) => setHiTitle(e.target.value)}
                  placeholder="उदाहरण: Next.js 16 आर्किटेक्चर की बेस्ट प्रैक्टिस"
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-base font-semibold text-text-primary focus:border-primary focus:outline-none"
                />
              )}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold uppercase tracking-wider text-text-primary">
                  URL Slug
                </label>
                <button
                  type="button"
                  onClick={generateSlug}
                  className="text-[11px] font-semibold text-primary hover:text-text-primary"
                >
                  Generate from title
                </button>
              </div>
              <div className="mt-1.5 flex rounded-xl border border-border bg-background focus-within:border-primary">
                <span className="flex items-center pl-3.5 text-xs text-text-muted">/articles/</span>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value);
                    setSlugManuallyEdited(true);
                  }}
                  placeholder="nextjs-16-architecture-best-practices"
                  className="h-10 w-full rounded-xl bg-transparent px-2 text-xs font-mono text-text-primary focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-text-primary">
                {language === "en" ? "Summary / Excerpt" : "Hindi Summary"}
              </label>
              <textarea
                rows={2}
                lang={language}
                value={language === "en" ? description : hiDescription}
                onChange={(e) => (language === "en" ? setDescription : setHiDescription)(e.target.value)}
                placeholder={
                  language === "en"
                    ? "A compelling one or two sentence summary of the article..."
                    : "लेख का एक-दो वाक्यों में सारांश..."
                }
                className="mt-1.5 w-full rounded-xl border border-border bg-background p-3 text-xs leading-relaxed text-text-primary focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Markdown Content Editor with Formatting Toolbar */}
          <div className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <label className="text-xs font-bold uppercase tracking-wider text-text-primary">
                {language === "en" ? "Article Content (Markdown)" : "Hindi Content (Markdown)"}
              </label>
              <div className="flex gap-1 rounded-lg border border-border bg-background p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("write")}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    activeTab === "write"
                      ? "bg-surface-elevated text-primary shadow-2xs"
                      : "text-text-muted hover:text-text-primary"
                  }`}
                >
                  Write
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("preview")}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    activeTab === "preview"
                      ? "bg-surface-elevated text-primary shadow-2xs"
                      : "text-text-muted hover:text-text-primary"
                  }`}
                >
                  Preview
                </button>
              </div>
            </div>

            {/* Quick Markdown Toolbar */}
            {activeTab === "write" && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background/50 p-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => insertFormatting("**", "**")}
                  className="rounded-lg px-2.5 py-1 font-bold hover:bg-surface-elevated"
                  title="Bold"
                >
                  B
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("*", "*")}
                  className="rounded-lg px-2.5 py-1 italic hover:bg-surface-elevated"
                  title="Italic"
                >
                  I
                </button>
                <span className="text-border">|</span>
                <button
                  type="button"
                  onClick={() => insertFormatting("## ")}
                  className="rounded-lg px-2 py-1 font-semibold hover:bg-surface-elevated"
                  title="Heading 2"
                >
                  H2
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("### ")}
                  className="rounded-lg px-2 py-1 font-semibold hover:bg-surface-elevated"
                  title="Heading 3"
                >
                  H3
                </button>
                <span className="text-border">|</span>
                <button
                  type="button"
                  onClick={() => insertFormatting("> ")}
                  className="rounded-lg px-2.5 py-1 hover:bg-surface-elevated"
                  title="Quote"
                >
                  &ldquo; Quote
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("- ")}
                  className="rounded-lg px-2.5 py-1 hover:bg-surface-elevated"
                  title="Bullet list"
                >
                  • List
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("1. ")}
                  className="rounded-lg px-2.5 py-1 hover:bg-surface-elevated"
                  title="Numbered list"
                >
                  1. Numbered
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("```typescript\n", "\n```")}
                  className="rounded-lg px-2 py-1 font-mono hover:bg-surface-elevated"
                  title="Code block"
                >
                  &lt;/&gt; Code
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting("[link text](", ")")}
                  className="rounded-lg px-2 py-1 hover:bg-surface-elevated"
                  title="Hyperlink"
                >
                  🔗 Link
                </button>
                <button
                  type="button"
                  onClick={() =>
                    insertFormatting(
                      "\n\n| Option | Best for | Cost | Notes |\n| --- | --- | --- | --- |\n| ",
                      " |  |  |  |\n|  |  |  |  |\n\n",
                    )
                  }
                  className="rounded-lg px-2 py-1 hover:bg-surface-elevated"
                  title="Comparison table"
                >
                  ▦ Table
                </button>
                <span className="text-border">|</span>
                <button
                  type="button"
                  onClick={() => inlineFileInputRef.current?.click()}
                  disabled={uploadingInline}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold text-primary hover:bg-primary/10 transition-colors disabled:opacity-50"
                  title="Upload image to Cloudinary and insert into article"
                >
                  {uploadingInline ? "⏳ Uploading..." : "🖼️ Image"}
                </button>
                <input
                  ref={inlineFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleInlineUpload(e.target.files[0]);
                      e.target.value = "";
                    }
                  }}
                />
              </div>
            )}

            <div className="mt-3">
              {activeTab === "write" ? (
                <>
                  <textarea
                    ref={textareaRef}
                    rows={20}
                    lang={language}
                    value={editorContent}
                    onChange={(e) => setEditorContent(e.target.value)}
                    onPaste={handleEditorPaste}
                    onDrop={handleEditorDrop}
                    placeholder="Write your story using markdown (## Headings, **bold**, lists, > blockquotes, ![images]...)..."
                    className="w-full rounded-xl border border-border bg-background p-4 font-mono text-xs leading-relaxed text-text-primary focus:border-primary focus:outline-none"
                  />
                  <p className="mt-2 text-[11px] text-text-muted">
                    💡 <strong>Image Support</strong>: Click <strong>🖼️ Image</strong>, drag &amp; drop photos, or paste screenshots (<kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">Ctrl+V</kbd>) directly into the editor to upload to Cloudinary.
                  </p>
                  {uploadNotice && (
                    <div className="mt-2.5 flex items-center justify-between rounded-xl border border-primary/20 bg-primary/10 px-3.5 py-2.5 text-xs font-medium text-primary">
                      <span>💡 {uploadNotice}</span>
                      <button
                        type="button"
                        onClick={() => setUploadNotice(null)}
                        className="ml-2 font-bold hover:opacity-80"
                        title="Dismiss notice"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="min-h-96 rounded-xl border border-border bg-background p-6">
                  {editorContent ? (
                    <ArticleContent content={editorContent} />
                  ) : (
                    <p className="text-xs text-text-muted">Type markdown content to see live preview.</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Focus keyword, key takeaways and FAQs for the active language */}
          <FrameworkFields
            key={`framework-${language}`}
            language={language}
            focusKeyword={framework[language].focusKeyword}
            onFocusKeyword={(focusKeyword) =>
              setFramework((all) => ({ ...all, [language]: { ...all[language], focusKeyword } }))
            }
            takeaways={framework[language].takeaways}
            onTakeaways={(takeaways) => setFramework((all) => ({ ...all, [language]: { ...all[language], takeaways } }))}
            faq={framework[language].faq}
            onFaq={(faq) => setFramework((all) => ({ ...all, [language]: { ...all[language], faq } }))}
          />

          {/* SEO for the active language (switch at the top of the form) */}
          <div className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-text-primary">
                SEO · {language === "en" ? "English" : "हिंदी"}
              </h2>
              <span className="text-[11px] text-text-muted">Empty fields use the article&apos;s own title, summary and cover.</span>
            </div>
            <SeoFields
              key={language}
              value={seo[language]}
              onChange={(next) => setSeo((all) => ({ ...all, [language]: next }))}
              auto={{
                title: language === "en" ? title : hiTitle || title,
                description: language === "en" ? description : hiDescription || description,
                image: imageUrl || undefined,
              }}
              titleTemplate={seoContext.titleTemplate[language]}
              url={`${seoContext.siteUrl}/${language}/articles/${slug || "your-article"}`}
              lang={language}
            />
          </div>
        </div>

        {/* Right Column: SEO score, publication settings & Cover Customizer */}
        <div className="space-y-5">
          <SeoScorePanel
            analysis={seoScores[language]}
            language={language}
            format={articleFormat}
            onFormat={setArticleFormat}
            note={
              language === "hi" && !hasHindi
                ? "No Hindi version yet: /hi shows the English article. Write a Hindi title and text to score it."
                : undefined
            }
          />

          {/* Publishing Settings */}
          <div className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-text-primary">
              Publishing Settings
            </h2>

            <div>
              <label className="block text-xs font-medium text-text-primary">Category / Topic</label>
              <select
                value={topicSlug}
                onChange={(e) => setTopicSlug(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-text-primary focus:border-primary focus:outline-none"
              >
                {topics.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-primary">Author (content owner)</label>
              <p className="mt-0.5 text-[11px] text-text-muted">
                Who is responsible for the article. Shown to readers only if writers&apos; names are on (Admin → SEO).
              </p>
              <select
                value={authorId}
                onChange={(e) => setAuthorId(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-text-primary focus:border-primary focus:outline-none"
              >
                {authors.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-primary">Read Time (minutes)</label>
              <input
                type="number"
                min={1}
                max={120}
                value={readTime}
                onChange={(e) => setReadTime(parseInt(e.target.value, 10) || 1)}
                className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-text-primary focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-text-primary">Publication Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ArticleStatus)}
                className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-text-primary focus:border-primary focus:outline-none"
              >
                <option value="PUBLISHED">Published</option>
                <option value="IN_REVIEW">In review (fact-check before publishing)</option>
                <option value="DRAFT">Draft</option>
                <option value="ARCHIVED">Archived</option>
              </select>
            </div>

            <PublishDateField value={publishedAt} onChange={setPublishedAt} status={status} />
          </div>

          <ArticleTypeCard
            articleType={articleType}
            onArticleType={setArticleType}
            sponsorName={sponsorName}
            onSponsorName={setSponsorName}
            sponsorUrl={sponsorUrl}
            onSponsorUrl={setSponsorUrl}
          />

          <ClusterCard
            isPillar={isPillar}
            onIsPillar={setIsPillar}
            pillarSlug={pillarSlug}
            onPillarSlug={setPillarSlug}
            pillars={pillars}
            currentSlug={slug}
          />

          <ListingsCard value={relatedListings} onChange={setRelatedListings} listings={listings} />

          <DownloadsCard value={resources} onChange={setResources} />

          {/* Editorial Promotion Flags */}
          <div className="rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs space-y-3.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-text-primary">
              Editorial Promotion
            </h2>

            <label className="flex items-center gap-3 text-xs font-medium text-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="size-4 rounded accent-primary"
              />
              Featured (leads its category page)
            </label>

            <label className="flex items-center gap-3 text-xs font-medium text-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={editorsPick}
                onChange={(e) => setEditorsPick(e.target.checked)}
                className="size-4 rounded accent-primary"
              />
              Editor&apos;s Pick (offered first by Fill in Homepage → Editors&apos; Picks)
            </label>

            <label className="flex items-center gap-3 text-xs font-medium text-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={trending}
                onChange={(e) => setTrending(e.target.checked)}
                className="size-4 rounded accent-primary"
              />
              Trending (ranks first on its category page; offered first by Fill in Homepage → Trending)
            </label>
          </div>

          {/* Cloudinary Cover Image Uploader */}
          <CoverImageUploader
            imageUrl={imageUrl}
            imageAlt={imageAlt}
            onImageChange={setImageUrl}
            onAltChange={setImageAlt}
          />
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface-elevated/95 p-4 backdrop-blur-md shadow-lg">
        <div className="flex items-center gap-2">
          {saveSuccess && !unsaved ? (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-success">
              <span className="size-2 rounded-full bg-success animate-pulse" />
              Changes saved live!
            </span>
          ) : error ? (
            <span className="text-xs font-medium text-error">⚠️ {error}</span>
          ) : uploadNotice ? (
            <span className="text-xs font-medium text-primary line-clamp-1">
              💡 {uploadNotice}
            </span>
          ) : unsaved ? (
            <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
              <span className="size-2 rounded-full bg-accent" />
              Unsaved changes, kept in this browser (safe to refresh) until you{" "}
              {isEditing ? "save" : "publish"}.
            </span>
          ) : (
            <span className="text-xs text-text-muted">
              {isEditing
                ? "Editing article — click Save Changes to publish."
                : "Drafting new article."}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SeoScoreBadges
            scores={[
              { code: "en", score: seoScores.en.score },
              ...(hasHindi ? [{ code: "hi" as const, score: seoScores.hi.score }] : []),
            ]}
            active={language}
            onSelect={showSeoScore}
          />
          {isEditing && slug && (
            <Link
              href={`/${language}/articles/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-text-primary shadow-xs transition-colors hover:border-primary/40 hover:text-text-primary"
            >
              👁️ View Live Article ↗
            </Link>
          )}
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-6 text-xs font-semibold text-surface-elevated shadow-xs transition-colors hover:bg-primary-hover disabled:opacity-60"
          >
            {loading ? "Saving..." : isEditing ? "Save Changes" : "Publish Article"}
          </button>
        </div>
      </div>
    </form>
  );
}
