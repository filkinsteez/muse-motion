/** "English", "日本語", "Deutsch"; adds the region when two project languages share a language. */
export function languageName(locale: string, projectLocales: string[] = []): string {
  if (locale === 'pt-BR') return 'Português (Brasil)';
  if (locale === 'es-419') return 'Español (Latinoamérica)';
  if (locale === 'en-GB') return 'English (UK)';
  const [lang, region] = locale.split('-');
  let name = lang;
  try {
    name = new Intl.DisplayNames([locale], { type: 'language' }).of(lang) ?? lang;
  } catch {
    // unknown tag: keep the code
  }
  name = name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  const shared = projectLocales.filter((l) => l.split('-')[0] === lang).length > 1;
  return shared && region ? `${name} (${region})` : name;
}
