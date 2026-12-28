import { Globe, Moon, Sun } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import type { Language } from "../types.ts";

interface HeaderBarProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function HeaderBar({
  language,
  onLanguageChange,
  isDark,
  onToggleTheme,
}: HeaderBarProps) {
  const t = getMessages(language);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
        <a
          href="#top"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap text-base font-bold tracking-tight sm:text-xl"
        >
          <img
            src="/favicon.svg"
            alt=""
            className="h-8 w-8 shrink-0 sm:h-9 sm:w-9"
          />
          <span>
            <span className="text-[var(--ink)]">KFS</span>{" "}
            <span className="text-[#5B3FD6] dark:text-[#FFB81C]">Audit</span>
          </span>
        </a>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div className="relative flex items-center">
            <Globe
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 h-4 w-4 text-[var(--ink-muted)]"
            />
            <label htmlFor="kfs-language-select" className="sr-only">
              {t.language.label}
            </label>
            <select
              id="kfs-language-select"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as Language)}
              className="min-h-11 max-w-[128px] cursor-pointer appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-2 pl-8 pr-5 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] sm:max-w-none sm:pr-7"
            >
              <option value="en">{t.language.en}</option>
              <option value="hi">{t.language.hi}</option>
              <option value="te">{t.language.te}</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? t.themeToggle.toLight : t.themeToggle.toDark}
            className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--primary-soft)]"
          >
            {isDark ? (
              <Sun aria-hidden="true" className="h-5 w-5" />
            ) : (
              <Moon aria-hidden="true" className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
