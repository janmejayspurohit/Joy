import rasengan from '../../shell/assets/rasengan.svg';
import sharingan from '../../shell/assets/sharingan.svg';
import type { AppIcon } from '../../core/settings.ts';

export const APP_ICONS: Record<AppIcon, { label: string; image: string }> = {
  sharingan: { label: 'Sharingan', image: sharingan },
  rasengan: { label: 'Rasengan', image: rasengan },
};
