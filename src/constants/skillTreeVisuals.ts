/**
 * Skill Tree Visual Registry — sigils and visual identity for skill trees.
 *
 * Used by SkillTreeScreen tab headers and DashboardScreen skill summary.
 * The meta fields (sigil, colors, label, description) are owned by
 * skillTreeMeta.ts (PR-04 boot import split) and re-shaped here into
 * the long-standing SkillTreeVisual records; consumers that need only
 * the meta should import skillTreeMeta.ts directly.
 */
import { SkillTreeType } from '@/types/game';
import type { PxIconName } from '@/lib/pixel/icons';
import { SKILL_TREE_META, getSkillTreeMeta } from './skillTreeMeta';

export interface SkillTreeVisual {
  id: SkillTreeType;
  sigil: PxIconName;
  color: string;
  accentColor: string;
  label: string;
  description: string;
}

function toVisual(tree: SkillTreeType): SkillTreeVisual {
  const meta = SKILL_TREE_META[tree];
  return {
    id: meta.id,
    sigil: meta.icon,
    color: meta.color,
    accentColor: meta.accentColor,
    label: meta.label,
    description: meta.description,
  };
}

export const SKILL_TREE_VISUALS: Record<SkillTreeType, SkillTreeVisual> = {
  [SkillTreeType.Gunslinger]: toVisual(SkillTreeType.Gunslinger),
  [SkillTreeType.Demolition]: toVisual(SkillTreeType.Demolition),
  [SkillTreeType.Scavenger]: toVisual(SkillTreeType.Scavenger),
  [SkillTreeType.Fixer]: toVisual(SkillTreeType.Fixer),
};

export function getSkillTreeVisual(tree: SkillTreeType): SkillTreeVisual {
  const meta = getSkillTreeMeta(tree);
  return {
    id: meta.id,
    sigil: meta.icon,
    color: meta.color,
    accentColor: meta.accentColor,
    label: meta.label,
    description: meta.description,
  };
}
