/**
 * Server configuration loaded from environment variables.
 */

export const FIXED_GEMINI_MODEL = "gemini-4-hydrogen";
export const BACKUP_GEMINI_MODEL = "gemini-helium";
export const ALLOWED_GEMINI_MODELS = [
  FIXED_GEMINI_MODEL,
  BACKUP_GEMINI_MODEL,
] as const;

export interface AppConfig {
  geminiModel: string;
  backupGeminiModel: string;
  geminiApiKey: string;
  fakeGemini: boolean;
  rateLimitPerMinute: number;
  maxImageBytes: number;
  maxTextChars: number;
  maxChatMessages: number;
  maxChatChars: number;
  geminiTimeoutMs: number;
  isProduction: boolean;
}

export function getConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsedRateLimit = Number.parseInt(
    env.RATE_LIMIT_PER_MINUTE ?? "20",
    10,
  );
  const rateLimitPerMinute =
    Number.isFinite(parsedRateLimit) && parsedRateLimit > 0
      ? parsedRateLimit
      : 20;

  return {
    geminiModel: FIXED_GEMINI_MODEL,
    backupGeminiModel: BACKUP_GEMINI_MODEL,
    geminiApiKey: env.GEMINI_API_KEY ?? "",
    fakeGemini: env.FAKE_GEMINI === "1",
    rateLimitPerMinute,
    maxImageBytes: 4 * 1024 * 1024,
    maxTextChars: 15_000,
    maxChatMessages: 20,
    maxChatChars: 2_000,
    geminiTimeoutMs: 45_000,
    isProduction: env.NODE_ENV === "production",
  };
}
