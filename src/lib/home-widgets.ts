/** Panels of the personal homepage; shared by the homepage and the admin dashboard defaults. */
export const HOME_WIDGETS = [
  { key: 'attention', label: 'Needs your attention' }, { key: 'tasks', label: 'My tasks' }, { key: 'meetings', label: 'Upcoming meetings' },
  { key: 'announcements', label: 'Announcements' }, { key: 'requests', label: 'Collaboration requests' }, { key: 'documents', label: 'Recently modified documents' },
  { key: 'recent', label: 'Recently opened' }, { key: 'bookmarks', label: 'Saved items' }, { key: 'groups', label: 'My Working Groups' }, { key: 'activity', label: 'Activity in my groups' },
] as const;
