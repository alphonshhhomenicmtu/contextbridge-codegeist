import { describe, expect, it } from 'vitest';
import { confluenceDraftBody, resolveConfluenceSpaceId } from '../src/confluence/spaceId';
import type { AdfDocument } from '../src/types';

const adf: AdfDocument = { type: 'doc', version: 1, content: [] };

describe('Confluence spaceId resolution', () => {
  it('keeps an already-numeric space id and does not require a lookup row', () => {
    expect(resolveConfluenceSpaceId('4242', [])).toBe('4242');
  });

  it('resolves a space key to the numeric id and posts that id', () => {
    const spaceId = resolveConfluenceSpaceId('SRE', [
      { id: '123456', key: 'sre' },
      { id: '999', key: 'OTHER' },
    ]);
    const body = confluenceDraftBody(spaceId, 'RCA', adf);
    expect(spaceId).toBe('123456');
    expect(body.spaceId).toBe('123456');
    expect(body.spaceId).not.toBe('SRE');
    expect(JSON.stringify(body)).not.toContain('"spaceId":"SRE"');
  });

  it('refuses to treat an unresolved space key as spaceId', () => {
    expect(() => resolveConfluenceSpaceId('SRE', [])).toThrow(/numeric spaceId/);
    expect(() => resolveConfluenceSpaceId('SRE', [{ id: 'not-a-number', key: 'SRE' }])).toThrow(
      /numeric spaceId/,
    );
    expect(() => confluenceDraftBody('SRE', 'RCA', adf)).toThrow(/Refusing to post/);
  });
});
