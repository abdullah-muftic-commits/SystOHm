/** Panels of the personal homepage; shared by the homepage and the admin dashboard defaults. */
export const HOME_WIDGETS = [
  { key: 'attention', label: 'Needs a response' }, { key: 'followup', label: 'Coordination follow-up' },
  { key: 'leadership', label: 'Group reviews and requests' }, { key: 'tasks', label: 'My tasks' }, { key: 'meetings', label: 'Confirmed meetings' },
  { key: 'announcements', label: 'Announcements' }, { key: 'requests', label: 'Collaboration requests' }, { key: 'documents', label: 'Recently modified documents' },
  { key: 'recent', label: 'Recently opened' }, { key: 'bookmarks', label: 'Saved items' }, { key: 'groups', label: 'My Working Groups' }, { key: 'questions', label: 'Open group questions' }, { key: 'activity', label: 'Activity in my groups' },
] as const;

export const secondaryWidgets = new Set(['meetings', 'announcements', 'recent', 'bookmarks', 'groups', 'questions']);
