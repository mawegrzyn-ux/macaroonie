// The platform's own pages, for platform admins: on the rail and in the
// search (they aren't in any group's menu).
export const PLATFORM_SECTION = {
  kind: 'section', id: '_platform', label: 'Platform', icon: 'Shield',
  description: 'Every group on Macaroonie, the backlog and the tests.',
  children: [
    { kind: 'link', id: '_platform_home', label: 'Platform', route: '/platform', icon: 'Shield', children: [] },
    { kind: 'link', id: '_platform_backlog', label: 'Backlog', route: '/backlog', icon: 'KanbanSquare', children: [] },
    { kind: 'link', id: '_platform_testing', label: 'Testing', route: '/testing', icon: 'FlaskConical', children: [] },
  ],
}
