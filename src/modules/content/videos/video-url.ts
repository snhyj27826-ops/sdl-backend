export const VIDEO_SOURCES = ['youtube', 'tiktok'] as const;
export type VideoSource = (typeof VIDEO_SOURCES)[number];

export interface ParsedVideoUrl {
  source: VideoSource;
  // The platform's own id: 11 characters on YouTube, a long number on TikTok.
  externalId: string;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
]);
const YOUTUBE_ID = /^[\w-]{11}$/;
const TIKTOK_ID = /^\d{8,25}$/;

// Works out the platform and video id from a link an admin pastes. Returns
// null for anything else, including TikTok short links (vm.tiktok.com),
// which only the TikTok servers can resolve.
export function parseVideoUrl(input: string): ParsedVideoUrl | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    return youtube(parts[0]);
  }
  if (YOUTUBE_HOSTS.has(host)) {
    if (parts[0] === 'watch') {
      return youtube(url.searchParams.get('v'));
    }
    if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
      return youtube(parts[1]);
    }
    return null;
  }
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    // /@user/video/<id>, /embed/v2/<id>, /embed/<id>, /v/<id>.html
    const id =
      parts[1] === 'video'
        ? parts[2]
        : parts[0] === 'embed'
          ? parts[parts.length - 1]
          : parts[0] === 'v'
            ? parts[1]?.replace(/\.html$/, '')
            : undefined;
    return id && TIKTOK_ID.test(id)
      ? { source: 'tiktok', externalId: id }
      : null;
  }
  return null;
}

function youtube(id: string | null | undefined): ParsedVideoUrl | null {
  return id && YOUTUBE_ID.test(id)
    ? { source: 'youtube', externalId: id }
    : null;
}
