import { ChevronDown, Globe, Moon, Sun } from "lucide-react";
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
    <header className="glass-header sticky top-0 z-30">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4 sm:h-[76px] sm:px-6">
        <a
          href="#top"
          className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[12px]"
        >
          <span className="logo-sheen inline-flex shrink-0 rounded-[9px]">
            <img
              src="/favicon.svg"
              alt=""
              className="h-9 w-9 shrink-0 sm:h-10 sm:w-10"
            />
          </span>
          <span aria-hidden="true" className="h-5 w-px shrink-0 bg-[#D9BF8C]/35" />
          <span className="font-display text-[22px] leading-none tracking-[0.01em] sm:text-[26px]">
            <span className="text-[var(--ink)]">KFS</span>{" "}
            <span className="text-[#D9BF8C]">Audit</span>
          </span>
        </a>

        <div className="flex shrink-0 items-center gap-2">
          <div className="relative flex items-center">
            <Globe
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 h-4 w-4 text-[var(--primary)]"
            />
            <label htmlFor="kfs-language-select" className="sr-only">
              {t.language.label}
            </label>
            <select
              id="kfs-language-select"
              value={language}
              onChange={(e) => onLanguageChange(e.target.value as Language)}
              className="control-luxury h-11 min-h-11 max-w-[116px] cursor-pointer appearance-none rounded-[12px] border border-[var(--border-strong)]/55 bg-[var(--surface-subtle)] py-2 pl-8 pr-7 text-sm font-semibold text-[var(--ink)] sm:max-w-none sm:pr-8"
            >
              <option value="en">{t.language.en}</option>
              <option value="hi">{t.language.hi}</option>
              <option value="te">{t.language.te}</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2 h-4 w-4 text-[var(--primary)]"
            />
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? t.themeToggle.toLight : t.themeToggle.toDark}
            className="control-luxury flex h-11 min-h-11 w-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-[var(--border-strong)]/55 bg-[var(--surface-subtle)] text-[var(--primary)]"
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
