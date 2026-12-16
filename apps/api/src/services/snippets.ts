import { env } from '../config/env.js';

export function buildSnippets(studyId: string) {
  const baseUrl = env.APP_URL.replace(/\/$/, '');
  const html = `<script src="${baseUrl}/sdk/tracker.js" data-study-id="${studyId}" defer></script>`;
  const nextjs = `import Script from 'next/script';

// Letakkan di app/layout.tsx (RootLayout)
<Script
  src="${baseUrl}/sdk/tracker.js"
  data-study-id="${studyId}"
  strategy="afterInteractive"
/>`;

  return { html, nextjs };
}
