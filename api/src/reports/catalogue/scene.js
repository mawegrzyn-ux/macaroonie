// src/reports/catalogue/scene.js
//
// The live restaurant (docs/RESTAURANT_SCENE.md): its tables have nothing to
// count, so this file only says why no report reads them.

/** Where this file comes in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 155

/** This area's tables that no subject reads, and why (decisions.js gathers them). */
export const decisions = {
  out: { 'Layouts and designs with nothing to count': ['scene_plans', 'scene_links', 'scene_plan_versions', 'scene_crews', 'scene_things', 'scene_drawings', 'scene_models'] },
}

export const subjects = []
