"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/cn";
import {
  ARTICLE_FORMATS,
  GROUP_LABELS,
  GROUP_ORDER,
  scoreRating,
  type ArticleFormat,
  type CheckGroup,
  type CheckStatus,
  type SeoAnalysis,
} from "@/lib/seo/score";

// RankMath-style SEO score of the article editor: the score card with every
// check grouped and explained, and the small badges in the sticky save bar.
// The rules themselves live in src/lib/seo/score.ts.

const rating = {
  good: { text: "text-success", dot: "bg-success", soft: "bg-success/10 border-success/30", label: "Good" },
  ok: { text: "text-warning", dot: "bg-warning", soft: "bg-warning/10 border-warning/30", label: "Needs work" },
  poor: { text: "text-error", dot: "bg-error", soft: "bg-error/10 border-error/30", label: "Poor" },
} as const;

const statusOrder: Record<CheckStatus, number> = { fail: 0, warn: 1, pass: 2, na: 3 };

const statusIcon: Record<CheckStatus, { mark: string; className: string }> = {
  pass: { mark: "✓", className: "bg-success/15 text-success" },
  warn: { mark: "!", className: "bg-warning/15 text-warning" },
  fail: { mark: "✕", className: "bg-error/10 text-error" },
  na: { mark: "–", className: "bg-background text-text-muted" },
};

export function SeoScoreRing({ score, size = 64 }: { score: number; size?: number }) {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const style = rating[scoreRating(score)];
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-border" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
          className={cn(style.text, "transition-[stroke-dashoffset] duration-500")}
        />
      </svg>
      <span className={cn("absolute inset-0 grid place-items-center text-base font-bold tabular-nums", style.text)}>
        {score}
      </span>
    </div>
  );
}

/** Score pills for the sticky save bar; clicking one opens that language's checks. */
export function SeoScoreBadges({
  scores,
  active,
  onSelect,
}: {
  scores: Array<{ code: "en" | "hi"; score: number }>;
  active: "en" | "hi";
  onSelect: (code: "en" | "hi") => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">SEO</span>
      {scores.map(({ code, score }) => {
        const style = rating[scoreRating(score)];
        return (
          <button
            key={code}
            type="button"
            onClick={() => onSelect(code)}
            title={`SEO score of the ${code === "en" ? "English" : "Hindi"} version: ${score}/100 (${style.label}). Click to see what to fix.`}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold tabular-nums transition-opacity hover:opacity-80",
              style.soft,
              style.text,
              active === code && scores.length > 1 && "ring-2 ring-primary/30",
            )}
          >
            <span className={cn("size-2 rounded-full", style.dot)} aria-hidden="true" />
            {scores.length > 1 && <span className="text-[10px] uppercase">{code}</span>}
            {score}
            <span className="font-medium opacity-70">/100</span>
          </button>
        );
      })}
    </div>
  );
}

export function SeoScorePanel({
  analysis,
  language,
  format,
  onFormat,
  note,
}: {
  analysis: SeoAnalysis;
  language: "en" | "hi";
  format: ArticleFormat;
  onFormat: (format: ArticleFormat) => void;
  /** Shown above the checks, e.g. when the Hindi version is still empty. */
  note?: string;
}) {
  const { score, checks, counts } = analysis;
  const style = rating[scoreRating(score)];
  const byGroup = (group: CheckGroup) =>
    checks.filter((c) => c.group === group).sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);
  // Sections with errors start open, like RankMath.
  const [open, setOpen] = useState<Set<CheckGroup>>(
    () => new Set(GROUP_ORDER.filter((g, i) => i === 0 || byGroup(g).some((c) => c.status === "fail"))),
  );
  const toggle = (group: CheckGroup) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  return (
    <section
      id="seo-score"
      aria-labelledby="seo-score-heading"
      className="scroll-mt-6 space-y-4 rounded-2xl border border-border bg-surface-elevated p-6 shadow-2xs"
    >
      <div className="flex items-center gap-4">
        <SeoScoreRing score={score} />
        <div className="min-w-0">
          <h2 id="seo-score-heading" className="text-xs font-bold uppercase tracking-wider text-text-primary">
            SEO score · {language === "en" ? "English" : "हिंदी"}
          </h2>
          <p className={cn("mt-0.5 text-sm font-bold", style.text)}>
            {score}/100 · {style.label}
          </p>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {counts.fail} {counts.fail === 1 ? "error" : "errors"} · {counts.warn} to improve · {counts.pass} passed
          </p>
        </div>
      </div>

      {note && (
        <p className="rounded-xl border border-border bg-background p-3 text-[11px] leading-snug text-text-secondary">{note}</p>
      )}

      <label className="block">
        <span className="block text-xs font-medium text-text-primary">Article format (sets the length target)</span>
        <select
          value={format}
          onChange={(e) => onFormat(e.target.value as ArticleFormat)}
          className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-text-primary focus:border-primary focus:outline-none"
        >
          {(Object.keys(ARTICLE_FORMATS) as ArticleFormat[]).map((key) => (
            <option key={key} value={key}>
              {ARTICLE_FORMATS[key].label} ({ARTICLE_FORMATS[key].min.toLocaleString("en-IN")}–
              {ARTICLE_FORMATS[key].max.toLocaleString("en-IN")} words)
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-2">
        {GROUP_ORDER.map((group) => {
          const items = byGroup(group);
          const fails = items.filter((c) => c.status === "fail").length;
          const warns = items.filter((c) => c.status === "warn").length;
          const isOpen = open.has(group);
          return (
            <div key={group} className="rounded-xl border border-border bg-background/40">
              <button
                type="button"
                onClick={() => toggle(group)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
              >
                <span className="text-[11px] font-bold uppercase tracking-wider text-text-primary">{GROUP_LABELS[group]}</span>
                <span className="flex items-center gap-1.5">
                  {fails > 0 && (
                    <span className="rounded-full bg-error/10 px-2 py-0.5 text-[10px] font-bold text-error">
                      {fails} {fails === 1 ? "error" : "errors"}
                    </span>
                  )}
                  {warns > 0 && (
                    <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-bold text-warning">{warns} to improve</span>
                  )}
                  {fails === 0 && warns === 0 && (
                    <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">All good</span>
                  )}
                  <Icon name="chevronDown" className={cn("size-4 text-text-muted transition-transform", isOpen && "rotate-180")} />
                </span>
              </button>
              {isOpen && (
                <ul className="space-y-2.5 border-t border-border px-3 py-3">
                  {items.map((check) => (
                    <li key={check.id} className="flex items-start gap-2 text-[11px] leading-snug">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-px grid size-4 shrink-0 place-items-center rounded-full text-[9px] font-bold",
                          statusIcon[check.status].className,
                        )}
                      >
                        {statusIcon[check.status].mark}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={cn(
                            "block",
                            check.status === "pass" || check.status === "na" ? "text-text-secondary" : "font-medium text-text-primary",
                          )}
                        >
                          {check.text}
                        </span>
                        {check.hint && (check.status === "fail" || check.status === "warn") && (
                          <span className="mt-0.5 block text-text-muted">{check.hint}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-text-muted">
        Checked live in your browser as you type, like RankMath. 100 means the on-page basics are done; it doesn&apos;t
        guarantee a ranking. Facts still need a person&apos;s check before publishing (use the &quot;In review&quot; status).
      </p>
    </section>
  );
}
