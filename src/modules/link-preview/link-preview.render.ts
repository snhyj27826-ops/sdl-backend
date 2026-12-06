import { PreviewMeta } from './link-preview.types';
import { SITE_NAME } from './static-pages';

const escape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const tag = (
  attribute: 'property' | 'name',
  key: string,
  value?: string | number,
) =>
  value === undefined || value === ''
    ? ''
    : `    <meta ${attribute}="${key}" content="${escape(String(value))}" />\n`;

// A small page with only the tags link-preview crawlers read. People never
// get it: nginx only sends crawlers here.
export function renderPreviewHtml(meta: PreviewMeta): string {
  const { image } = meta;
  return `<!doctype html>
<html lang="mk">
  <head>
    <meta charset="utf-8" />
    <title>${escape(meta.title)}</title>
    <link rel="canonical" href="${escape(meta.url)}" />
${tag('name', 'description', meta.description)}${tag('property', 'og:type', meta.type)}${tag('property', 'og:site_name', SITE_NAME)}${tag('property', 'og:locale', 'mk_MK')}${tag('property', 'og:url', meta.url)}${tag('property', 'og:title', meta.title)}${tag('property', 'og:description', meta.description)}${tag('property', 'og:image', image.url)}${tag('property', 'og:image:secure_url', image.url.startsWith('https:') ? image.url : undefined)}${tag('property', 'og:image:type', image.type)}${tag('property', 'og:image:width', image.width)}${tag('property', 'og:image:height', image.height)}${tag('property', 'og:image:alt', image.alt)}${tag('property', 'article:published_time', meta.publishedTime)}${tag('property', 'article:modified_time', meta.modifiedTime)}${tag('name', 'twitter:card', 'summary_large_image')}${tag('name', 'twitter:title', meta.title)}${tag('name', 'twitter:description', meta.description)}${tag('name', 'twitter:image', image.url)}  </head>
  <body>
    <h1>${escape(meta.title)}</h1>
    <p>${escape(meta.description)}</p>
    <p><a href="${escape(meta.url)}">${escape(meta.url)}</a></p>
  </body>
</html>
`;
}
