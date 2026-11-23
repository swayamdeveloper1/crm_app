# MaterialTrack CRM — Screen Design (Project-Materials Trader)

| Document Control | |
|---|---|
| Document | IndustrialProducts_Design_CRM-Screens |
| Version | 0.1 |
| Status | Draft |
| Date | 27 Oct 2026 |
| Created by | Alaeque (CDO) |
| Reviewed by | Jeff (CPO) |
| Approved by | Murthy (CTO) |

**Source brief:** `D:\Swayam\Swayam\Swayam\04_Build-Deliver\Product-CRM\CRM-Product.md`
**Industry:** Industrial Products (trader of pipes, fittings, valves, plumbing fixtures, safety and MEP materials)
**Clickable prototype:** [IndustrialProducts_Design_CRM-Screens.html](IndustrialProducts_Design_CRM-Screens.html). Open it in any browser. It has no dependencies other than Google Fonts.
**Theme:** tokens from `Templates/swayam.css` (`--primary #003c52`, `--primary-light #03704e`, `--accent #fead06`, radii, shadows, Inter + Plus Jakarta Sans), with light and dark modes.

> All company names, people and figures in the prototype are fictional sample data. Competitor brand names come from the brief, and their figures are placeholders.

---

## 1. Users and navigation

| Role | Main device | Lands on | Main jobs |
|---|---|---|---|
| Field sales rep | Phone (PWA) | Field app home → Log visit | Check in at a site, log the visit in under 2 minutes, scan cards, clear follow-ups |
| Sales manager | Desktop + phone | Sales dashboard | Daily, monthly and territory view, pipeline review, quotation follow-through |
| Service / dispatch | Desktop | Complaints | Register complaints, record root cause, close them out |

**Desktop:** left sidebar grouped as Overview · Customers · Sales · Service & insight. The top bar has global search, the sync/offline status, a territory filter, a **Log visit** button, a dark-mode toggle and the user menu.
**Mobile (<760 px):** the sidebar is replaced by a bottom bar (Home · Visits · **Log visit** · Pipeline · Tasks), with Log visit as the centre action button.

## 2. Screen inventory

| # | Screen | Brief § | Key elements | Main actions |
|---|---|---|---|---|
| 1 | **Sales dashboard**: Daily / Monthly / Territory tabs | §13 | Daily: visits done/planned, new leads, quotes sent, today's visits, due/overdue follow-ups. Monthly: pipeline, weighted forecast, sales won, conversion ratio, pipeline by stage, loss reasons. Territory: Vadodara, Ahmedabad, Surat, Mumbai, Pune compared | Log visit, drill into visits and tasks |
| 2 | **Accounts** list | §2A | Rank A/B/C, customer type filter chips, territory, credit limit, payment terms, 12-month purchases, open opportunities | New account, open Account 360 |
| 3 | **Account 360** | §2A, §2B, §11 | Tabs: Overview · Contacts · Projects · Opportunities · Quotations · Complaints. Overview shows 12-month buying history by category, frequency, outstanding opportunities, a **cross-sell gap** hint, company details (GST, turnover, credit, terms, branches) and key contacts | Log visit, new opportunity, WhatsApp a contact |
| 4 | **Contacts** | §2B | Several contacts per company, each with a buying role (Decision Maker / Approver / Influencer / End User), department, mobile/WhatsApp and email. Role filter | Scan business card, new contact |
| 5 | **Projects** list | §3 | Projects grouped by stage (Tendering → Operational) with value per stage. Project table with customer, stage and estimated material value | New project |
| 6 | **Project detail** | §3 | Stage tracker, **opportunity potential by category** (Pipes ₹5 L, Valves ₹2 L, …) showing which categories already have an opportunity, linked opportunities, visit history, consultant/contractor, project contacts | Log site visit, create an opportunity for a category |
| 7 | **Visits** | §4 | Planned vs completed, visit-type filter (Site / Office / Follow-up / Technical / Complaint), outcome text, photo count | Plan visit, check in, log visit |
| 8 | **Log visit** (the 2-minute form) | §4, §12 | Account → project, visit-type chips, auto GPS, duration, site photos, discussion-topic chips that reveal fields (requirement, competitor brand and price, tender details), voice note, **outcome chips that create next actions** (with due dates) | Save visit. Follow-ups are created; offline saves are queued |
| 9 | **Opportunities**: Board + List | §5 | Kanban by stage with probability (Lead 10% → Won 100%, Lost 0%), value per column, weighted forecast in the header | Advance stage, mark lost (loss reason required) |
| 10 | **Quotations** | §8 | KPIs (quoted, awaiting decision, approved, RFQ→quote time), status chips (Submitted / Under Review / Revised / Approved / Rejected), revision number, **loss reason** | New quotation |
| 11 | **Follow-ups** | §9 | Overdue · Today · This week · Later. Each item shows its source (visit / quotation / complaint) and owner | Mark done, new follow-up |
| 12 | **Complaints & service** | §10 | Open/in-progress KPIs, average resolution time, count by type (Leakage, Damage, Short Supply, Wrong Material, Delayed Delivery), root cause, owner, status | Register complaint |
| 13 | **Product interest** | §6 | Heat-map of customers × category (Piping, Fittings, Valves, Safety, Plumbing Fixtures) plus sub-category chips and a cross-sell gap summary | Open account |
| 14 | **Competitor intelligence** | §7 | Competitor, brand/range, pricing vs us, lead time, strength, weakness, number of sites where seen | Add from a visit |
| 15 | **Field app (mobile)** | §12 | Four phone mock-ups: Home with one-touch check-in, Log visit, Business-card scan with role tagging and WhatsApp hello, Offline mode | n/a (reference screens) |
| 16 | **Screen index & document control** | n/a | Map of every screen to the brief, sign-offs, list of things to try | n/a |

## 3. Key flows

1. **Visit → follow-up (core loop):** Log visit → pick outcome chips → next actions with due dates are created → they appear in Follow-ups and on the dashboard → reminders go out.
2. **Project → pipeline:** a visit is linked to a project → the project's category potential is captured → **Create opportunity** per category → the opportunity moves through stages → the weighted forecast updates.
3. **Quotation → decision:** RFQ → quotation (revisions tracked) → Approved, which sets the opportunity to PO Expected/Won, or Rejected, which **requires a loss reason** that feeds the dashboard's loss-reason chart.
4. **Complaint → resolution:** register → owner and root cause → In Progress → Resolved. Open complaints show on the account and in the nav badge.
5. **Offline:** in the prototype, click the green **Synced** pill. Saves are queued, a banner shows the count, and the queue syncs when the device is back online.

## 4. States covered in the prototype

- **Empty:** every list and table has a message (e.g. "No contacts yet. Scan a business card…").
- **Offline:** top-bar pill, banner with queued count, and a toast on save that says "will sync when online".
- **Feedback:** toasts after each action. Overdue items are red, due-today items are amber.
- **Loading and error:** not drawn in the clickable file. The build should use skeleton rows for tables and cards, and an inline retry banner per card for errors.

## 5. UI expectations for BackendArchitect / DatabaseArchitect

- Every **Visit** links to an Account and (optionally) a Project, and stores type, GPS point, duration, photos[], voice note, topics[], outcome tags[] and created follow-ups.
- **Outcome tag → follow-up template** mapping (action + due offset) must be configurable data, not code.
- Opportunity stage → probability is a lookup table, because the forecast uses it.
- Quotation keeps a revision history, and loss reason is a required enum when status = Rejected.
- Account-level aggregates (12-month value by category, order frequency, outstanding opportunity value) should come from one endpoint, because Account 360 renders them together.
- Contacts carry a buying-role enum. WhatsApp action uses the mobile number.
- Every list endpoint needs a territory filter (the top-bar filter is global).

## 6. Accessibility and responsiveness

- Real `<button>`/`<a>` elements, visible `:focus-visible` ring in `--accent`, `aria-current` on the active nav item, labelled icon buttons.
- Status is never shown by colour alone; every badge has text.
- Layout works at 375 px with no horizontal page scroll. Wide tables and the kanban scroll inside their own containers.
- Dark mode follows the OS setting and can also be switched in the app; it respects reduced-motion.

## 7. Open points for review

1. **Offline mode** is in the brief (§12) and in these screens, but the company's recent RS/SOW policy (PROP-20261024-02) treats offline as a Phase 2 option. Decide whether it is in scope for Phase 1 before estimating.
2. Business-card scanning and voice-note transcription need an OCR/speech service, which is a cost and vendor decision.
3. The brand mark "MaterialTrack" is a placeholder product name. Confirm the name and the client logo.

## 8. Validation (TaskEngine §7)

- [x] Industry identified (Industrial Products) and the brief's terms used (customer types, categories, territories, stages)
- [x] Every section of the brief (§1–§13) maps to at least one screen (see §2 table)
- [x] Mobile-first field flow; visit can be logged with taps only, aiming for under 2 minutes
- [x] Colours, type and radii come from `Templates/swayam.css`; light and dark modes
- [x] Empty and offline states shown. Loading and error states are specified for the build (§4)
- [x] Document Control names come from `CXO/team-roster.md` via the UI/UX design row of the sign-off matrix
- [ ] Planner output (roles/permission matrix) — not yet produced; screens were derived straight from the business brief. Run `1Planner-Agent` before the build to confirm role-based menus.
- [ ] Customer review of screen list and naming
