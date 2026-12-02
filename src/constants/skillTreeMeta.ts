/**
 * Skill Tree metadata — the lightweight identity of each tree
 * (PR-04 boot import split).
 *
 * This module is deliberately dependency-free apart from the tree
 * enum and the icon-name type: content and boot-path consumers that
 * only need a tree's sigil / colors / label (action skill views, HUD
 * summaries) import from here instead of skillTreeVisuals.ts, so the
 * visual registry — and everything it rides with — stays out of their
 * import graph. skillTreeVisuals.ts builds its records from these
 * entries; this file is the single source for the meta fields.
 */
import { SkillTreeType } from '@/types/game';
import type { PxIconName } from '@/lib/pixel/icons';

export interface SkillTreeMeta {
  id: SkillTreeType;
  /** Painted/stencil glyph name for the tree's sigil. */
  icon: PxIconName;
  color: string;
  accentColor: string;
  label: string;
  description: string;
}

export const SKILL_TREE_META: Record<SkillTreeType, SkillTreeMeta> = {
  [SkillTreeType.Gunslinger]: {
    id: SkillTreeType.Gunslinger,
    icon: 'bullseye',
    color: '#FF4B5C',
    accentColor: '#FFEA3A',
    label: 'Gunslinger',
    description: 'Weapon damage, crits, and attack speed.',
  },
  [SkillTreeType.Demolition]: {
    id: SkillTreeType.Demolition,
    icon: 'diamondIn',
    color: '#FF9000',
    accentColor: '#FFEA3A',
    label: 'Demolition',
    description: 'Explosives, armor break, and stagger.',
  },
  [SkillTreeType.Scavenger]: {
    id: SkillTreeType.Scavenger,
    icon: 'recycle',
    color: '#7CFC00',
    accentColor: '#B2FF59',
    label: 'Scavenger',
    description: 'Idle, loot, and economy boosts.',
  },
  [SkillTreeType.Fixer]: {
    id: SkillTreeType.Fixer,
    icon: 'hammer',
    color: '#2EC4B6',
    accentColor: '#FFD166',
    label: 'Fixer',
    description: 'Crafting, repair, vehicles, and trade.',
  },
};

export function getSkillTreeMeta(tree: SkillTreeType): SkillTreeMeta {
  return (
    SKILL_TREE_META[tree] ?? {
      id: tree,
      icon: 'bullseye',
      color: '#B8B0A8',
      accentColor: '#34303A',
      label: String(tree),
      description: 'Unknown skill tree.',
    }
  );
}
