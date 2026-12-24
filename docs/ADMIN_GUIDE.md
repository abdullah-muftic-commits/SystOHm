# Administration guide

Administration (More → Administration) is available to people whose roles include administrative
permissions. Every change is recorded in the audit log and in Change history, where earlier values can be
restored.

| Section | What you can do |
| --- | --- |
| Overview | Health: storage, failed background jobs, email delivery, whether the background worker is running, accounts awaiting approval, audit-chain verification. |
| People & invitations | Invite one person or a CSV list; approve, suspend, deactivate and reactivate accounts; set guest expiry; assign roles; see who uses two-factor authentication. |
| Working Groups | Create, rename, recolour, archive groups (each group's pattern follows from its code, in the colour you choose); appoint leaders and co-leaders; coordinator access per group (read-only or full, with or without internal channels). |
| Roles & permissions | Permission matrix for Action-wide and group roles; custom roles. System roles keep their safety limits (for example, Super Administrator never includes confidential content access). |
| Appearance & navigation | Platform name, colours, logo, **typeface** (Schibsted Grotesk by default, plus Inter, Newsreader & Source Sans, IBM Plex, Source and Newsreader & Jakarta), order within the top bar and the More menu, modules on/off, home-page widgets. |
| Content & workflows | Repository categories, metadata fields, task statuses and priorities, document review workflow, privacy notice, help texts. |
| Email & notifications | Email templates with placeholders; outbox of captured or sent emails. |
| Data & privacy | Storage quota and upload limits, retention periods, registration rules, read-only archival mode, workspace export, Zenodo deposits, the optional assistant, privacy requests. |
| Templates | Document, page and database templates for everyone. |
| Public pages | Text of public pages (privacy notice, help). |
| Change history | Every configuration change with before/after values; restore with one click. |
| Audit log | Search, filter and export audit records; verify the hash chain. |

## Common tasks

**Onboard a Working Group.** Working Groups → New group (code, name, colour, objectives) → appoint
leaders → invite members from People & invitations, choosing the group and role in the invitation.

**Appoint the Action-wide Coordinator.** Give the person the *Action-wide Coordinator* role, then in
Working Groups → Coordinator access choose for each group: no access, read-only or full, and whether
internal channels are included. The coordinator never receives deletion, security, leadership or MC
decision rights.

**Grant exceptional access to confidential content** (for example for an investigation). Assign the
*Confidential content access* role with an expiry date. Granting it and every item opened with it appear
in the security audit log. Remove it afterwards.

**Enable the assistant.** Data & privacy → Assistant. Choose a self-hosted model (data stays on your
infrastructure) or Anthropic Claude (external). An external provider requires your confirmation that a
data processing agreement and transfer safeguards are in place, and can never receive restricted material.
Choose the highest classification that may be sent. Give the *Use the AI assistant* permission to the
roles that should have it.

**Connect Zenodo.** Set `ZENODO_TOKEN` (and `ZENODO_URL=https://sandbox.zenodo.org` for a trial) on the
server. Holders of *Deposit approved outputs* (Chair and Vice-Chair by default) then use Public outputs.

**End of the Action.** Data & privacy → switch on archival mode (everything becomes read-only, enforced
in the database), export the complete workspace, deposit public outputs, and follow the archival plan.

## What administrators cannot do

- Read group-internal or private research content by default.
- Edit or delete audit records (the database refuses, for every account).
- Bypass row-level security from the interface.
- Sign in as another user. (The demonstration role switcher exists only with `DEMO_MODE=true`.)
