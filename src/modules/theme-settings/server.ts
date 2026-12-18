import { getDb } from '@/db';
import { buildDefaultPortalThemeRecord, getActiveThemeConfig } from './service';
import type { PortalThemeRecord } from './types';

/** Safely loads global portal theme for SSR layouts with zero-crash fallback during static prerender. */
export async function getActiveThemeConfigSafe(): Promise<PortalThemeRecord> {
  try {
    return await getActiveThemeConfig(getDb());
  } catch {
    return buildDefaultPortalThemeRecord();
  }
}
