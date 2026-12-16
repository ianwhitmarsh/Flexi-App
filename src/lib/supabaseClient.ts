/** Lazily-created Supabase client (native-friendly: AsyncStorage + URL polyfill). */

import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from './config';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured');
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
    tieRefreshToForeground(client);
  }
  return client;
}

/**
 * Refresh the session only while the app is on screen.
 *
 * `autoRefreshToken` runs a timer, and iOS suspends timers in the background.
 * An app left in the background past the token's lifetime came back with an
 * expired session and failed its first request — usually the one the user
 * just tapped. Supabase's React Native guidance is to start and stop the
 * refresher with the app's state, which is what this does.
 *
 * Web manages this itself through page visibility, so it is native-only.
 */
function tieRefreshToForeground(sb: SupabaseClient) {
  if (Platform.OS === 'web') return;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') sb.auth.startAutoRefresh();
    else sb.auth.stopAutoRefresh();
  });
}
