import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../utils/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../db/repositories/settings', () => ({
  default: { getValue: (key: string) => ({ plex_url: 'http://plex:32400', plex_token: 'TOKEN' })[key] ?? null },
}));

import { fetchMediaImage, imageLink } from '../mediaImages';

afterEach(() => vi.unstubAllGlobals());

describe('imageLink', () => {
  it('points at Prunerr, never at the media server', () => {
    expect(imageLink('/library/metadata/1/thumb/2')).toBe('/api/images/library/metadata/1/thumb/2');
    expect(imageLink('/Items/ab/Images/Primary?tag=x')).toBe('/api/images/Items/ab/Images/Primary?tag=x');
    expect(imageLink('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(imageLink('http://plex/a.jpg?X-Plex-Token=t')).toBeUndefined();
    expect(imageLink('/accounts')).toBeUndefined();
  });
});

describe('fetchMediaImage', () => {
  const reply = (type: string) => {
    const fetchMock = vi.fn(async (_url: string) => new Response('img', { headers: { 'content-type': type } }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('fetches an image with the token', async () => {
    const fetchMock = reply('image/jpeg');
    expect(await fetchMediaImage('/library/metadata/1/thumb/2')).toMatchObject({ type: 'image/jpeg' });
    expect(fetchMock.mock.calls[0]![0]).toBe('http://plex:32400/library/metadata/1/thumb/2?X-Plex-Token=TOKEN');
  });

  it.each(['/accounts', '/library/metadata/1', '/library/metadata/1/thumb/2/../../../../accounts', '/library/metadata/1/thumb/2%2f..', '/Items/ab/Images/Primary', '//evil.example/library/metadata/1/thumb/2'])(
    'asks the media server nothing for %s',
    async (path) => {
      const fetchMock = reply('image/jpeg');
      expect(await fetchMediaImage(path)).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('passes on nothing but pictures', async () => {
    reply('text/html');
    expect(await fetchMediaImage('/library/metadata/1/thumb/2')).toBeNull();
    reply('image/svg+xml');
    expect(await fetchMediaImage('/library/metadata/1/thumb/2')).toBeNull();
  });
});
