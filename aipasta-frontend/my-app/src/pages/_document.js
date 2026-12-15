import { Html, Head, Main, NextScript } from "next/document";

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var stored = localStorage.getItem('aipasta-theme');
    var theme = (stored === 'light' || stored === 'dark') ? stored : 'dark';
    var root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    if (!stored) {
      localStorage.setItem('aipasta-theme', theme);
    }
  } catch (e) {
    var fallbackRoot = document.documentElement;
    fallbackRoot.classList.remove('light', 'dark');
    fallbackRoot.classList.add('dark');
    fallbackRoot.setAttribute('data-theme', 'dark');
    fallbackRoot.style.colorScheme = 'dark';
  }
})();
`;

export default function Document() {
  return (
    <Html lang="en" suppressHydrationWarning>
      <Head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </Head>
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
