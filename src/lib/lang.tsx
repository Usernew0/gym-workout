import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { applyDocumentLang, isRtl, Lang, readStoredLang, storeLang, translate } from './i18n.js';

interface LangContextValue {
  lang: Lang;
  rtl: boolean;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: string) => string;
}

const LangContext = createContext<LangContextValue>({
  lang: 'en',
  rtl: false,
  setLang: () => {},
  toggleLang: () => {},
  t: (key: string) => translate('en', key),
});

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readStoredLang());

  useEffect(() => {
    applyDocumentLang(lang);
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    storeLang(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Lang = prev === 'ar' ? 'en' : 'ar';
      storeLang(next);
      return next;
    });
  }, []);

  const t = useCallback((key: string) => translate(lang, key), [lang]);

  const value = useMemo<LangContextValue>(
    () => ({ lang, rtl: isRtl(lang), setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t],
  );

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
