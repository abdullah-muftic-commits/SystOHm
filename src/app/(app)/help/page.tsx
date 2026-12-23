import Link from 'next/link';
import { LifeBuoy, Keyboard, Eye, Users, MessagesSquare, FileText, ListChecks, CalendarDays, Gavel, Waypoints, Search, Bell, ShieldCheck, Accessibility, Flag } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { renderMarkdown } from '@/lib/markdown';
import { PageHeader, Card, Kbd } from '@/components/ui';

export const metadata = { title: 'Help' };

const SECTIONS = [
  { id: 'start', icon: Flag, title: 'Getting started' },
  { id: 'groups', icon: Users, title: 'Working Groups and roles' },
  { id: 'visibility', icon: Eye, title: 'Who can see what' },
  { id: 'messages', icon: MessagesSquare, title: 'Messages' },
  { id: 'documents', icon: FileText, title: 'Documents and files' },
  { id: 'tasks', icon: ListChecks, title: 'Tasks and projects' },
  { id: 'meetings', icon: CalendarDays, title: 'Meetings and calendar' },
  { id: 'decisions', icon: Gavel, title: 'Decisions' },
  { id: 'hub', icon: Waypoints, title: 'Working across groups' },
  { id: 'search', icon: Search, title: 'Finding things' },
  { id: 'notifications', icon: Bell, title: 'Notifications' },
  { id: 'shortcuts', icon: Keyboard, title: 'Keyboard shortcuts' },
  { id: 'privacy', icon: ShieldCheck, title: 'Your privacy' },
  { id: 'a11y', icon: Accessibility, title: 'Accessibility' },
];

function S({ id, title, icon: Icon, children }: { id: string; title: string; icon: typeof Flag; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-display text-xl text-ink"><span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent"><Icon className="h-4 w-4" /></span>{title}</h2>
        <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2 [&_b]:font-medium [&_b]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_a]:text-primary [&_a:hover]:underline">{children}</div>
      </Card>
    </section>
  );
}

const SHORTCUTS: [React.ReactNode, string][] = [
  [<><Kbd>Ctrl</Kbd>/<Kbd>⌘</Kbd> <Kbd>K</Kbd></>, 'Search or jump anywhere'], [<Kbd key="s">/</Kbd>, 'Open quick search'], [<Kbd key="q">?</Kbd>, 'This help page'],
  [<><Kbd>g</Kbd> <Kbd>h</Kbd></>, 'Go to Home'], [<><Kbd>g</Kbd> <Kbd>u</Kbd></>, 'Catch up'], [<><Kbd>g</Kbd> <Kbd>i</Kbd></>, 'Inbox'], [<><Kbd>g</Kbd> <Kbd>m</Kbd></>, 'Messages'],
  [<><Kbd>g</Kbd> <Kbd>x</Kbd></>, 'Cross-WG Hub'], [<><Kbd>g</Kbd> <Kbd>t</Kbd></>, 'Tasks'], [<><Kbd>g</Kbd> <Kbd>c</Kbd></>, 'Calendar'], [<><Kbd>g</Kbd> <Kbd>r</Kbd></>, 'Repository'],
  [<><Kbd>g</Kbd> <Kbd>d</Kbd></>, 'Decisions'], [<><Kbd>g</Kbd> <Kbd>p</Kbd></>, 'People'], [<><Kbd>g</Kbd> <Kbd>s</Kbd></>, 'Search'],
  [<Kbd key="e">Enter</Kbd>, 'Send a message (Shift+Enter for a new line)'], [<Kbd key="esc">Esc</Kbd>, 'Close a dialog, thread or menu'], [<Kbd key="at">@</Kbd>, 'Mention someone in a message or comment'],
];

export default async function HelpPage() {
  const u = await requireUser();
  const s = await getSettings();
  return (
    <div className="mx-auto w-full">
      <PageHeader icon={<LifeBuoy />} eyebrow="User guide" title="How SystOHm Connect works" subtitle="Short answers in plain language. If something is unclear, ask in the cross-WG lounge or contact the platform administrators." />
      {s.pages.helpIntro && <Card className="prose-sc mb-6 p-6" dangerouslySetInnerHTML={{ __html: renderMarkdown(s.pages.helpIntro) }} />}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Help topics" className="lg:sticky lg:top-24 lg:self-start">
          <ul className="flex flex-wrap gap-1 lg:flex-col">
            {SECTIONS.map((x) => <li key={x.id}><a href={`#${x.id}`} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-ink-2 transition hover:bg-surface-2 hover:text-ink"><x.icon className="h-3.5 w-3.5 text-muted" />{x.title}</a></li>)}
          </ul>
        </nav>
        <div className="space-y-5">
          <S id="start" title="Getting started" icon={Flag}>
            <p>Your <Link href="/">home page</Link> shows what needs you: tasks, meetings, mentions, reviews and requests. <Link href="/catch-up">Catch up</Link> summarises what changed while you were away, and the <Link href="/inbox">Inbox</Link> lists your notifications.</p>
            <ul><li>Complete your <Link href="/settings">profile</Link> so colleagues can find you by expertise. You choose who sees each optional field.</li>
              <li>Open your Working Group from the Groups menu in the top bar. Every group has the same sections, so once you know one, you know them all.</li>
              <li>Use the <b>New</b> button at the top to create a document, task, meeting, decision or request from anywhere.</li></ul>
          </S>
          <S id="groups" title="Working Groups and roles" icon={Users}>
            <p>You can belong to several groups, with a different role in each (for example Leader in WG1 and Member in WG3). Roles decide what you can do:</p>
            <ul><li><b>Members</b> take part in their groups: discuss, write, take on tasks.</li>
              <li><b>WG Leaders and Co-leaders</b> manage their group&apos;s workspace, members and approvals.</li>
              <li><b>Coordinators</b> can be given read-only or full access to groups to support coordination, but cannot delete research records, change security, change leadership or approve Management Committee decisions.</li>
              <li><b>Management Committee members</b> do not automatically see research content: access follows group membership.</li>
              <li><b>Guests</b> see only what is explicitly shared with them, usually for a limited time.</li></ul>
          </S>
          <S id="visibility" title="Who can see what" icon={Eye}>
            <p>Every item shows its visibility next to the title. Choose it when you create something and change it later with <b>Share</b>:</p>
            <ul><li><b>Private</b> — only you and people you add.</li><li><b>Project</b> — the project team.</li><li><b>Group</b> — members of the owning Working Group.</li>
              <li><b>Selected groups</b> — the owning group plus groups you choose, each with its own access level.</li><li><b>Whole Action</b> — all members.</li><li><b>External guests</b> — named guests, with an expiry date.</li></ul>
            <p>Access levels are <b>View</b>, <b>Comment</b>, <b>Edit</b>, <b>Manage</b> (sharing, deleting, locking) and, where enabled, <b>Approve</b>. These rules are enforced by the server and the database, not just hidden in the interface: if you cannot open something, it will not appear in search, counts or notifications either.</p>
          </S>
          <S id="messages" title="Messages" icon={MessagesSquare}>
            <p>Channels belong to a group or to the whole Action; direct messages are private to their participants. Reply in a <b>thread</b> to keep conversations tidy, mark a message as a <b>question</b> so it is tracked until answered, and <b>pin</b> important messages.</p>
            <p>Any message can become a task, decision, agenda item or knowledge page from its menu — the new item links back to the conversation.</p>
          </S>
          <S id="documents" title="Documents and files" icon={FileText}>
            <p>Documents are edited together in real time. Comments and suggestions sit next to the text, versions are saved automatically, and you can name important versions. When a document is ready, request a review; once approved it is locked so it cannot change by accident.</p>
            <p>Files keep their version history. One file can be shared with several groups without making copies, so everyone always sees the latest version. Deleted items go to the bin for {s.retention.trashDays} days.</p>
            <p>Import and export: Word, Markdown and HTML can be imported; documents export to Word, Markdown, HTML and print/PDF. Complex Word layouts may not survive import exactly — check the result.</p>
          </S>
          <S id="tasks" title="Tasks and projects" icon={ListChecks}>
            <p>Tasks have one responsible person, optional assignees, a due date, a checklist and dependencies. Switch between list, board, calendar and timeline views. Projects group a small team with its tasks and documents, including temporary teams across groups.</p>
          </S>
          <S id="meetings" title="Meetings and calendar" icon={CalendarDays}>
            <p>Create a meeting with a fixed time or run an <b>availability poll</b>. Build the agenda together, then create minutes from the meeting page: decisions and follow-up tasks recorded there link back to the meeting. Subscribe to your personal calendar feed from the calendar page; the link is secret and can be reset at any time.</p>
          </S>
          <S id="decisions" title="Decisions" icon={Gavel}>
            <p>The <Link href="/decisions">decision register</Link> records what was decided, by whom, why and what follows. Decisions move from draft through consultation or voting to approved or rejected; every step is kept. Management Committee decisions follow the formal COST rules — the register documents them, it does not replace the formal procedure.</p>
          </S>
          <S id="hub" title="Working across groups" icon={Waypoints}>
            <p>Need input from another Working Group? Send a <Link href="/hub">collaboration request</Link> instead of a long e-mail thread. The other group accepts or declines, a discussion channel is created automatically, and the request stays visible until it is closed with an outcome.</p>
          </S>
          <S id="search" title="Finding things" icon={Search}>
            <p>Press <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> anywhere. Use quotes for exact phrases and a minus sign to exclude words. <Link href="/search">Advanced search</Link> filters by type, group and date.</p>
          </S>
          <S id="notifications" title="Notifications" icon={Bell}>
            <p>You are notified when someone mentions you, assigns you a task, asks for your review or sends your group a request. In <Link href="/settings?tab=notifications">notification settings</Link> you can choose an e-mail digest, set quiet hours and turn individual types off.</p>
          </S>
          <S id="shortcuts" title="Keyboard shortcuts" icon={Keyboard}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">{SHORTCUTS.map(([k, l], i) => <div key={i} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2/60 px-3 py-1.5 text-sm"><dt className="text-ink-2">{l}</dt><dd className="shrink-0">{k}</dd></div>)}</dl>
            <p className="text-sm">All controls can be reached with <Kbd>Tab</Kbd>; the first <Kbd>Tab</Kbd> on each page offers a link to skip to the main content.</p>
          </S>
          <S id="privacy" title="Your privacy" icon={ShieldCheck}>
            <p>Read the <Link href="/privacy">privacy notice</Link>. You can download everything held about you and ask for corrections or deletion in <Link href="/settings?tab=privacy">Settings → Privacy &amp; data</Link>. Contribution records exist to give fair credit; the platform has no leaderboards.</p>
          </S>
          <S id="a11y" title="Accessibility" icon={Accessibility}>
            <p>The interface supports keyboard navigation, screen readers, light and dark themes, browser zoom and reduced motion (animations are minimised if your system asks for it). If something is hard to use, please tell the administrators — accessibility problems are treated as bugs.</p>
          </S>
          <p className="pb-6 text-center text-xs text-muted">Signed in as {u.name}. {s.branding.platformName} · {s.branding.actionName}</p>
        </div>
      </div>
    </div>
  );
}
