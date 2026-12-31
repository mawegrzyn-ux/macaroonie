// shared/registry/scene.js: the live restaurant's business objects
// (shared/registry/index.js says what a record holds).

export const objects = [
  {
    key: 'scene.plan', label: 'Floor plan', plural: 'Floor plans', words: ['practice layout', 'live restaurant', 'store layout', 'equipment layout'],
    table: 'scene_plans', subjects: [],
    page: '/live-restaurant',
    actions: ['use_practice_layout'],
  },
]
