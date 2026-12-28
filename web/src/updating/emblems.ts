import type { AppIcon } from '../../../core/settings.ts';
import type { Emblem } from './emblem.ts';
import { rasengan } from './rasengan.ts';
import { sharingan } from './sharingan.ts';

export const EMBLEMS: Record<AppIcon, Emblem> = { sharingan, rasengan };
