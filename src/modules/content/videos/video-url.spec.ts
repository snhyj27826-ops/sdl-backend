import { parseVideoUrl } from './video-url';

describe('parseVideoUrl', () => {
  const yt = (externalId: string) => ({ source: 'youtube', externalId });

  it.each([
    'https://www.youtube.com/watch?v=ytaNI_ASp8Q',
    'https://youtube.com/watch?feature=share&v=ytaNI_ASp8Q&t=10',
    'https://m.youtube.com/watch?v=ytaNI_ASp8Q',
    'http://youtu.be/ytaNI_ASp8Q?si=abc',
    'https://www.youtube.com/shorts/ytaNI_ASp8Q',
    'https://www.youtube.com/live/ytaNI_ASp8Q',
    'https://www.youtube.com/embed/ytaNI_ASp8Q',
    'https://www.youtube-nocookie.com/embed/ytaNI_ASp8Q?',
    '  https://www.youtube.com/watch?v=ytaNI_ASp8Q  ',
  ])('reads the YouTube id from %s', (url) => {
    expect(parseVideoUrl(url)).toEqual(yt('ytaNI_ASp8Q'));
  });

  it.each([
    'https://www.tiktok.com/@sdl.mk/video/7234567890123456789',
    'https://www.tiktok.com/@sdl.mk/video/7234567890123456789?lang=mk',
    'https://www.tiktok.com/embed/v2/7234567890123456789',
    'https://m.tiktok.com/v/7234567890123456789.html',
  ])('reads the TikTok id from %s', (url) => {
    expect(parseVideoUrl(url)).toEqual({
      source: 'tiktok',
      externalId: '7234567890123456789',
    });
  });

  it.each([
    '',
    'not a url',
    'ftp://youtube.com/watch?v=ytaNI_ASp8Q',
    'javascript:alert(1)',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/channel/UC123',
    'https://www.youtube.com/@sdl',
    'https://youtube.com.evil.com/watch?v=ytaNI_ASp8Q',
    'https://vm.tiktok.com/ZMabc123/',
    'https://www.tiktok.com/@sdl.mk',
    'https://vimeo.com/123456',
  ])('rejects %s', (url) => {
    expect(parseVideoUrl(url)).toBeNull();
  });
});
