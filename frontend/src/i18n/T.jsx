import { useLanguage } from "./LanguageContext";

// Translates a piece of screen text; anything without a translation stays in English.
export default function T({ children }) {
  const { t } = useLanguage();
  return typeof children === "string" ? t(children) : children;
}
