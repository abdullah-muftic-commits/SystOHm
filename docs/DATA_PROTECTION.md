# Data protection

SystOHm Connect includes technical and organisational safeguards that support compliance with the
EU General Data Protection Regulation (GDPR). **Installing the platform does not by itself make its
use GDPR-compliant.** The Action's data controller must, among other things, complete the privacy notice,
record the processing activities, choose a lawful basis, conclude data processing agreements with the
hosting, email and (if used) AI providers, and handle requests from data subjects.

## Who is responsible

The privacy notice shown at `/privacy` (editable in Administration → Content & workflows) contains
placeholders that the controller must complete: identity and contact details of the controller, the
contact for data protection questions, the hosting location and the processors used. The platform does
not invent these details.

## Personal data processed

| Category | Examples | Purpose |
| --- | --- | --- |
| Account | email, password hash, two-factor secret, status, sign-in sessions (IP address, browser) | Authentication, security |
| Profile | name, title, institution, country, discipline, expertise, ORCID, biography | Researcher directory, collaboration |
| Activity | documents, messages, comments, tasks, votes, contribution records | The Action's work |
| Logs | audit log, activity feed, notifications | Accountability, security, transparency |

Members control the visibility of optional profile fields (email, ORCID, website, links, biography,
languages) per field: all members, their groups only, or private.

## Data minimisation and privacy by default

- Accounts are created only by invitation and approval.
- Optional profile fields are empty by default; email addresses are visible to members only.
- No analytics, tracking, advertising or third-party scripts; fonts are self-hosted.
- The contribution records avoid rankings and productivity scores (specification section 19).
- Search and the assistant never reveal what a person may not open.
- The optional assistant is off by default. An external provider can be enabled only after an
  administrator records that a data processing agreement and transfer safeguards are in place; private
  conversations and material above the configured classification are never sent; each request is logged
  with the identifiers (not the content) of the items used.

## Retention (Administration → Data & privacy)

| Data | Default | Done by |
| --- | --- | --- |
| Items in the bin | deleted permanently after 30 days, with their files | worker (hourly) |
| Notifications | removed after 180 days | worker |
| Deactivated accounts | anonymised after 365 days: name replaced by “Former member”, profile cleared, email replaced, sessions and sign-in tokens deleted | worker |
| Audit records | kept (append-only) for the configured period (10 years) | — |
| Expired sessions, sign-in links and invitations | removed / marked expired | worker |
| Backups | as configured by the operator | operator |

Audit records keep the name recorded at the time of each event, because their purpose is to show who did
what. This is a legitimate-interest retention that the controller should mention in the privacy notice.
Content that a person wrote together with others (documents, decisions) stays with the Action after their
account is deactivated; their name on it is replaced only if the controller decides so.

## Data-subject rights

| Right | How |
| --- | --- |
| Access and portability | Settings → Privacy & data → *Download my data* (ZIP with account, profile, preferences, memberships, sessions, own messages and comments, documents they can still open, tasks, contributions, votes, notifications and the audit entries of their own actions). |
| Rectification | Members edit their profile; other corrections by request. |
| Erasure, restriction | Request from Settings → Privacy & data; handled by administrators in Administration → Data & privacy → Privacy requests, with a recorded outcome. |
| Objection, complaints | Contact details in the privacy notice. |

Every request and its handling is recorded in the audit log.

## Security of processing

See [SECURITY.md](SECURITY.md). Host the platform, its backups and any S3 storage in the EU/EEA, or
document the transfer safeguards.

## End of the Action

Switch on read-only archival mode (Administration → Data & privacy) at the end of the Action, export the
complete workspace in open formats, deposit approved public outputs in Zenodo (Public outputs), and then
archive or delete the remaining personal data according to the archival plan agreed by the Management
Committee.
