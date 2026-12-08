import { useLanguage } from "../i18n/LanguageContext";

export default function LanguageSwitch({ className = "" }) {
  const { language, setLanguage } = useLanguage();
  return (
    <button type="button" className={className || "ops-btn"} onClick={() => setLanguage(language === "hi" ? "en" : "hi")}
      lang={language === "hi" ? "en" : "hi"}>
      {language === "hi" ? "English" : "हिंदी"}
    </button>
  );
}
