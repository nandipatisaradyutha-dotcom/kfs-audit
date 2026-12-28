import en from "./en.json";
import hi from "./hi.json";
import te from "./te.json";
import type { Language } from "../types.ts";

export type Messages = typeof en;

export const DICTIONARIES: Record<Language, Messages> = {
  en,
  hi,
  te,
};

export function getMessages(language: Language): Messages {
  return DICTIONARIES[language] ?? en;
}
