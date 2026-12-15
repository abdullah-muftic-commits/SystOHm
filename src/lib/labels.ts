/* Display labels shared by server and client components (no database access). */
export const TASK_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'accent' | 'ochre' | 'primary' | 'success' | 'danger' }> = {
  proposed: { label: 'Proposed', tone: 'neutral' }, planned: { label: 'Planned', tone: 'info' }, in_progress: { label: 'In progress', tone: 'accent' },
  awaiting_input: { label: 'Awaiting input', tone: 'ochre' }, under_review: { label: 'Under review', tone: 'primary' }, completed: { label: 'Completed', tone: 'success' },
  on_hold: { label: 'On hold', tone: 'neutral' },
};
export const REQUEST_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'accent' | 'ochre' | 'primary' | 'success' | 'danger' }> = {
  open: { label: 'Open', tone: 'accent' }, acknowledged: { label: 'Acknowledged', tone: 'info' }, in_progress: { label: 'In progress', tone: 'primary' },
  awaiting_input: { label: 'Awaiting input', tone: 'ochre' }, responded: { label: 'Responded', tone: 'info' }, completed: { label: 'Completed', tone: 'success' },
  declined: { label: 'Declined', tone: 'danger' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};
export const DOC_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'accent' | 'ochre' | 'primary' | 'success' | 'danger' }> = {
  working: { label: 'Working draft', tone: 'neutral' }, under_review: { label: 'Under review', tone: 'ochre' }, submitted: { label: 'Submitted', tone: 'info' },
  approved: { label: 'Approved', tone: 'success' }, archived: { label: 'Archived', tone: 'neutral' },
};
export const MEETING_TYPES: Record<string, string> = {
  wg: 'Working Group meeting', cross_wg: 'Cross-WG meeting', mc: 'Management Committee', conference: 'Conference', workshop: 'Workshop',
  training_school: 'Training School', stsm: 'Short-Term Scientific Mission', deadline: 'Deadline', other: 'Other',
};

/** CRediT (Contributor Roles Taxonomy) — used to record contributions without rankings. */
export const CREDIT_ROLES = ['Conceptualization', 'Data curation', 'Formal analysis', 'Funding acquisition', 'Investigation', 'Methodology', 'Project administration', 'Resources',
  'Software', 'Supervision', 'Validation', 'Visualization', 'Writing – original draft', 'Writing – review & editing'];
export const REQUEST_TYPES: Record<string, string> = {
  input: 'Input or data', expertise: 'Expertise', review: 'Review or feedback', joint_work: 'Joint work', dependency: 'Dependency', resource: 'A resource',
};
export const GROUP_ROLE_LABEL: Record<string, string> = { leader: 'Leader', co_leader: 'Co-leader', member: 'Member', observer: 'Observer' };
