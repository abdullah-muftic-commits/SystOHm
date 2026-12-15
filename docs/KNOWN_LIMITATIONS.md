# Known limitations

Stated plainly so that nobody relies on something the platform does not do.

## Not implemented

| Area | Status | Workaround |
| --- | --- | --- |
| e-COST integration | Not implemented. e-COST is not assumed to offer an authentication or membership API; any integration must first be verified and authorised. | Invite members and record MC/WG membership in the platform. |
| Institutional single sign-on (eduGAIN, SAML, OpenID Connect) | Not implemented. | Email + password with two-factor authentication, or sign-in links. |
| Native DOCX/XLSX/PPTX co-editing (ONLYOFFICE, Collabora) | Not implemented; it needs a licensed server. | Rich-text documents with DOCX/Markdown/HTML import and export; office files are stored and versioned in the repository. |
| Direct Google Calendar / Microsoft Outlook integration | Not implemented. | Every member has a private iCalendar (ICS) subscription link that both can subscribe to; meetings also offer .ics downloads. |
| Push notifications on phones, native apps | Not implemented. | Responsive web interface; email notifications and digests; browser notifications while the site is open. |
| Server-side PDF generation | Documents and maps are printed to PDF through the browser's print dialog. | — |

## Implemented but not exercised against the real external service here

| Feature | Tested with | Before relying on it |
| --- | --- | --- |
| Email delivery (SMTP) | outbox capture mode | Set `SMTP_*`, send a test invitation, check spam filtering (SPF/DKIM). |
| Zenodo drafts | a local mock of the Zenodo REST API | Run one deposit against `https://sandbox.zenodo.org` first. Publishing always stays manual. |
| Assistant with Anthropic Claude | type-checked request code only (no API key in the test environment) | Test with a key and review the data-protection settings. The self-hosted (OpenAI-compatible) path was tested with a mock model. |
| ClamAV malware scanning | not run in the test environment | Enable the `clamav` profile and upload the EICAR test file. |
| S3 storage | not run in the test environment (local storage was used) | Upload, download and restore a file on the target bucket. |

## Other constraints

- **Realtime server scaling.** One realtime instance is supported out of the box. More need sticky
  routing by document (or a Hocuspocus Redis extension).
- **Grant periods and deliverables in the demo data are placeholders** marked “[Example]”. Official
  deliverables must be entered by authorised work-plan managers with their source (e.g. the MoU section);
  the platform refuses “official” deliverables without a source.
- **Brand colours chosen by administrators** are applied as given; a poor choice can reduce contrast.
  The defaults meet WCAG 2.1 AA.
- **Accessibility** was checked automatically (axe-core, WCAG 2.1 A/AA rules) on the main pages in
  light and dark mode, with visible keyboard focus throughout. A full manual keyboard and screen-reader
  evaluation has not been done; arrange one (ideally with assistive-technology users) before claiming
  conformance.
- **Audit records retain names** of people whose accounts were later anonymised (see DATA_PROTECTION.md).
- **Search language.** Full-text search uses English stemming; other languages are matched by exact words
  and title similarity.
- **Upload size.** Default limit 100 MB per file (Administration → Data & privacy); the reverse proxy must allow it too.
