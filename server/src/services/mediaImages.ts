import { createMediaServer, getMediaServerCredentials } from './mediaServer';
import logger from '../utils/logger';

/** Where Prunerr passes on images from the media server. See routes/images.ts. */
const IMAGE_ROUTE = '/api/images';
const TIMEOUT_MS = 15_000;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif|avif)\b/i;

/** The only paths passed on, so this can't be used to read anything else. */
const IMAGE_PATHS = {
  plex: /^\/library\/(metadata|collections)\/\d+\/(thumb|art|composite)\/\d+$/,
  jellyfin: /^\/Items\/[\w-]+\/Images\/(Primary|Backdrop)$/,
};

/**
 * The link the web UI shows a media server image by. A link straight to the
 * server would need its token, which would then be on every page and in every
 * backup.
 */
export function imageLink(path: string): string | undefined {
  if (/^https?:\/\//.test(path)) return /[?&](x-plex-token|api_?key)=/i.test(path) ? undefined : path;
  const [bare = ''] = path.split('?');
  return Object.values(IMAGE_PATHS).some((pattern) => pattern.test(bare)) ? `${IMAGE_ROUTE}${path}` : undefined;
}

export interface MediaImage {
  type: string;
  body: Buffer;
}

/** Fetch an image from the media server, or null when there is none at that path. */
export async function fetchMediaImage(path: string, tag?: string): Promise<MediaImage | null> {
  const server = getMediaServerCredentials();
  if (!server || !IMAGE_PATHS[server.type === 'plex' ? 'plex' : 'jellyfin'].test(path)) return null;
  const url = createMediaServer(server.type, server.url, server.credential).getImageUrl(
    tag ? `${path}?tag=${encodeURIComponent(tag)}` : path
  );
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !IMAGE_TYPES.test(type)) {
      await response.body?.cancel();
      return null;
    }
    return { type, body: Buffer.from(await response.arrayBuffer()) };
  } catch (error) {
    // Only the kind of error: its message can hold the link, token included.
    logger.debug(`Could not get ${path} from the media server: ${error instanceof Error ? error.name : 'error'}`);
    return null;
  }
}
