import { LocalAdapter, type PlatformAdapter } from './adapter.ts';
import { createNakaAdapter } from './naka.ts';

export function createAdapter(kind: string | undefined): PlatformAdapter {
  if (kind === 'naka') return createNakaAdapter();
  return new LocalAdapter();
}
