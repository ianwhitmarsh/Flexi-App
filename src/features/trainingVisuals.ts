/**
 * How training reads at a glance, shared by the profile wall and the
 * catalogue so a subject looks the same wherever a worker meets it.
 */

import type { Ionicons } from '@expo/vector-icons';

import { palette } from '@/constants/theme';
import type { ClearanceState } from '@/lib/credentials';
import type { CredentialKind } from '@/lib/types';

/** Icon and tint per subject, so a wall of these is scannable without reading it. */
export const KIND: Record<
  CredentialKind,
  { icon: keyof typeof Ionicons.glyphMap; tint: string; wash: string }
> = {
  safety: { icon: 'school', tint: palette.pulseTint, wash: palette.tintPrimary },
  allergen: { icon: 'alert-circle', tint: palette.fluxTint, wash: 'rgba(139,92,246,0.18)' },
  alcohol: { icon: 'wine', tint: palette.flareTint, wash: 'rgba(255,160,60,0.18)' },
  foodHandler: { icon: 'shield-checkmark', tint: '#7CA0FF', wash: 'rgba(59,107,255,0.20)' },
  equipment: { icon: 'cafe', tint: palette.pulseTint, wash: palette.tintPrimary },
  service: { icon: 'restaurant', tint: palette.fluxTint, wash: 'rgba(139,92,246,0.18)' },
  cash: { icon: 'card', tint: palette.likeDeep, wash: palette.tintLike },
};

/**
 * The dot beside a credential. This is the *clearance*, never the badge —
 * the badge itself is never dimmed, greyed, or marked expired.
 */
export const DOT: Record<ClearanceState, string> = {
  permanent: palette.like,
  current: palette.like,
  expiring: palette.flare,
  lapsed: palette.pass,
};
