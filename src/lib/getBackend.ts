/**
 * The app's backend: the live Supabase project, always.
 *
 * There is no demo mode. `MockBackend` still exists, but only as the in-memory
 * fixture the test suites run against — nothing in the app can reach it. A
 * build without Supabase credentials fails loudly at startup rather than
 * quietly running on fake data.
 */

import type { Backend } from './backend';
import { isSupabaseConfigured } from './config';
import { SupabaseBackend } from './supabaseBackend';

let instance: Backend | null = null;

export function getBackend(): Backend {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Flexi is not configured: EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set.',
    );
  }
  if (!instance) instance = new SupabaseBackend();
  return instance;
}
