import { describe, it, expect } from 'vitest';
import axios, { type AxiosError } from 'axios';
import { formatMeta } from '../logger';

describe('formatMeta', () => {
  it('handles a real failed request without throwing or showing its API key', async () => {
    const error = (await axios
      .get('http://127.0.0.1:9/', { headers: { 'X-Api-Key': 'SECRET' }, params: { apikey: 'SECRET' } })
      .catch((e: unknown) => e)) as AxiosError;

    // As winston merges it for logger.error('message', error), and nested.
    const merged = formatMeta({ ...error, service: 'prunerr' });
    const nested = formatMeta({ error });

    expect(merged).toContain('ECONNREFUSED');
    expect(nested).toContain('ECONNREFUSED');
    expect(merged + nested).not.toContain('SECRET');
  });

  it('survives circular data and keeps ordinary details', () => {
    const loop: Record<string, unknown> = { id: 1 };
    loop['self'] = loop;
    expect(() => formatMeta({ loop })).not.toThrow();
    expect(formatMeta({ status: 503, message: 'down' })).toBe('{"status":503,"message":"down"}');
    expect(formatMeta({})).toBe('');
  });
});
