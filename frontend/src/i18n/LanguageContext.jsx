/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { API_BASE_URL } from "../apiConfig";
import { getStoredToken, useAuth } from "../context/AuthContext";
import hi from "./hi";

const LanguageContext = createContext({ language: "en", setLanguage: () => {}, t: (s) => s });
const KEY = "sd_lang";

export function LanguageProvider({ children }) {
  const { user } = useAuth();
  const [chosen, setChosen] = useState(() => localStorage.getItem(KEY));
  // The choice made on this device wins, then the account's, then the dairy's default.
  const accountLanguage = user?.preferred_language === "hi" || user?.dairy?.default_language === "hi" ? "hi" : "en";
  const language = chosen || accountLanguage;

  useEffect(() => { document.documentElement.lang = language; }, [language]);

  const setLanguage = useCallback((next) => {
    localStorage.setItem(KEY, next);
    setChosen(next);
    const token = getStoredToken();
    if (token) {
      fetch(`${API_BASE_URL}/api/auth/profile/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Token ${token}` },
        body: JSON.stringify({ preferred_language: next }),
      }).catch(() => {});
    }
  }, []);

  const t = useCallback((text) => (language === "hi" ? hi[text] || text : text), [language]);

  return <LanguageContext.Provider value={{ language, setLanguage, t }}>{children}</LanguageContext.Provider>;
}

export const useLanguage = () => useContext(LanguageContext);
