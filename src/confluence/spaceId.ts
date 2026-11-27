import type { AdfDocument } from '../types';

/** Confluence v2 page create requires a numeric space id, not a space key. */
export function isNumericSpaceId(value: string): boolean {
  return /^[1-9][0-9]{0,18}$/.test(value);
}

export interface ConfluenceSpaceRecord {
  id?: string;
  key?: string;
}

/**
 * Turn a space key (or an already-numeric id) into the id the v2 pages API accepts.
 * A non-numeric key must match a lookup result. This function never returns the key itself.
 */
export function resolveConfluenceSpaceId(
  spaceKey: string,
  spaces: ConfluenceSpaceRecord[],
): string {
  const wanted = spaceKey.trim();
  if (!wanted) {
    throw new Error('Confluence space key is empty.');
  }
  if (isNumericSpaceId(wanted)) {
    return wanted;
  }

  const match = spaces.find((space) => (space.key ?? '').toUpperCase() === wanted.toUpperCase());
  const id = match?.id ?? '';
  if (!isNumericSpaceId(id)) {
    throw new Error(
      `Confluence space "${wanted}" did not resolve to a numeric spaceId. ` +
        'The v2 pages API requires spaceId, not the space key.',
    );
  }
  return id;
}

export function confluenceDraftBody(spaceId: string, title: string, adf: AdfDocument) {
  if (!isNumericSpaceId(spaceId)) {
    throw new Error(`Refusing to post "${spaceId}" as Confluence spaceId.`);
  }
  return {
    spaceId,
    status: 'draft' as const,
    title,
    body: {
      representation: 'atlas_doc_format' as const,
      value: JSON.stringify(adf),
    },
  };
}
