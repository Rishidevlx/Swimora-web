# Swimora Website & Pool Operations ERP — Coverage Map

This file maps every actual public page section, submenu, anchor, alias/orphan link, mobile navigation item, and staff route in SwimoraERP to its component, data owner, public fields, ERP operation, permission, acceptance test, and implementation status.

## 1. Public Website Sections, Submenus, Anchors & Aliases

| Page / Submenu | Component | Anchor / Route | Data Owner | Public Fields | ERP Operation | Permission | Acceptance Test | Status |
|---|---|---|---|---|---|---|---|---|
| Home / Hero | `HeroSection` | `#home` | Website static + Brand config | Tagline, hero video/poster, CTAs (`#find-your-programme`, `#schedule`) | None (hero video NEVER mounted behind staff UI) | Public | Hero loads cleanly on 360/390/768/1440px; hidden on `/staff/*` | Implemented |
| Find your programme | `ProgrammeDiscoverySection` | `#find-your-programme` | ERP `programmes` (allowlisted) | `id`, `shortTitle`, `discoverySummary`, image, link to `#programme-<id>` | Synced from published programmes | Public | All 7 programmes link to `#programme-<id>` | Implemented |
| Experiences & 5 Pillars | `ExperiencesSection` | `#experiences`, `#pillar-learn`, `#pillar-train`, `#pillar-move`, `#pillar-connect`, `#pillar-unwind` | Website static + pillar mapping | Pillar tabs/accordions, linked programme anchor | Read-only pillar discovery | Public | Keyboard arrow nav works on desktop tabs; mobile accordions expand; hash selects pillar | Implemented |
| About SWIMORA | `AboutSection` | `#about` | Website static | Story, Mission, Vision, Coaching principles, Journey | Optional content publishing later | Public | Direct anchor `#about` & submenu link land properly below sticky header | Implemented |
| Why SWIMORA? | `WhySwimoraSection` | `#why-swimora` | Website static | Reasons list | None | Public | Reachable from About dropdown & mobile drawer | Implemented |
| Gallery | `GallerySection` | `#gallery` | Website static (illustrative photos) | Titles, captions, lightbox preview | None (no unapproved child photos) | Public | Lightbox opens/closes with Escape & Arrow keys | Implemented |
| Programmes Index | `ProgramsSection` | `#programmes`, `#programs` (alias) | ERP `programmes` (allowlisted) | Title, tagline, description, learning focus, audience, coaching assessment flag | Admin/Content draft, Super Admin publish | Public | `#programs` alias scrolls to `#programmes`; no private rosters or internal notes | Implemented |
| Programme A — Little Waves | `ProgramsSection` | `#programme-little-waves` | ERP `programmes` (`little-waves`) | Published copy, eligibility, fee policy label, availability | Opens "Let's Talk" preselected to `little-waves`; Admissions lead capture | Public | Deep link `/#programme-little-waves` highlights card; "Ask about fees & admissions" keeps Little Waves selected on mobile | Implemented |
| Programme B — The First Stroke | `ProgramsSection` | `#programme-the-first-stroke` | ERP `programmes` (`the-first-stroke`) | Published copy, eligibility, fee policy label, availability | Opens "Let's Talk" preselected to `the-first-stroke` | Public | Preselected programme retained across tabs & mobile full-height sheet | Implemented |
| Programme C — Aqua Zumba & Aquatic Fitness | `ProgramsSection` | `#programme-aqua-fitness` (enquiries: `aquatic-fitness`, `aqua-zumba`) | ERP `programmes` (`aqua-fitness`) | Published copy, format notes, fee policy label | Opens "Let's Talk" preselected to `aqua-fitness` / `aqua-zumba` | Public | Both enquiry IDs accepted without duplicating DB programme record | Implemented |
| Programme D — Beyond the Basics | `ProgramsSection` | `#programme-beyond-the-basics` | ERP `programmes` (`beyond-the-basics`) | Published copy, coach assessment notice | Opens "Let's Talk" preselected to `beyond-the-basics`; assessment flag noted | Public | Assessment warning visible in card & enquiry sheet | Implemented |
| Programme E — Swim Together | `ProgramsSection` | `#programme-swim-together` | ERP `programmes` (`swim-together`) | Published copy, eligibility | Opens "Let's Talk" preselected to `swim-together` | Public | Sheet preselects `swim-together` and supports change option | Implemented |
| Programme F — Family Splash | `ProgramsSection` | `#programme-family-splash` | ERP `programmes` (`family-splash`) | Published copy, family supervision note | Opens "Let's Talk" preselected to `family-splash` | Public | Parent can register two children without merging by phone | Implemented |
| Programme G — Recreational Swimming | `ProgramsSection` | `#programme-recreational-swimming` | ERP `programmes` (`recreational-swimming`) | Published copy, pool access note | Opens "Let's Talk" preselected to `recreational-swimming` | Public | Sheet preselects `recreational-swimming` | Implemented |
| Trainers & Coaching / Facilities | `TrainersFacilitiesSection` | `#coaching`, `#facilities` (alias) | ERP `trainers` (public display profiles only) + static formats | Display name, public bio/role, coaching format cards (1:1, 3:1, 7:1, couples/family) | Trainer display profile toggle; no private phone/notes | Public | `#facilities` alias scrolls to `#coaching`; no private staff contacts leaked | Implemented |
| Schedule | `ScheduleSection` | `#schedule` | ERP `batches` / `dated_sessions` (availability labels only) | Indicative IST windows, `Seats available` / `Limited seats` / `Full` labels, closures notice | Public read of approved sessions; corporate & trainer rosters excluded | Public | No attendee names or rosters returned by public API | Implemented |
| Fees & Enrolment | `MembershipSection` | `#fees`, `#membership` (alias) | ERP `plans` / `fee_versions` (`is_public = 1` only) | Explicitly public approved INR fee OR "Fee confirmed by the SWIMORA team" | Every card opens same accessible "Let's Talk" sheet; test booking mode gated | Public | Team-confirmed policy consistent across page, sheet, assistant, and API; NO project prices | Implemented |
| Contact & Corporate Request | `ContactSection`, `EnquiryForm` | `#contact` | ERP `contacts`, `enquiries`, `corporate_requests` | Form, verified-only contact info, Corporate Swim request tab | Retry-safe lead creation (`clientSubmissionId`), separate WhatsApp consent, pending corporate request | Public | Double submit creates 1 lead; corporate request starts `requested` (never auto-confirms) | Implemented |
| Let's Talk Sheet | `LetsTalkSheet` | Modal / Mobile Full-Height Sheet (triggered from all programme cards & fees) | ERP `publicService`, `aiService`, `calendlyService`, `admissionsService` | Title "Let's Talk", subtitle "Connect with Swimora", 4 paths: Ask about fees, View available batches, Book a call, Talk to the team | Grounded public Q&A, live availability, Calendly/callback, retry-safe enquiry | Public | Focus trapped & returned; input preserved across tabs; mobile full-height sheet; no AI required for enquiry | Implemented |
| Floating WhatsApp | `FloatingWhatsApp` | Global overlay | Config (`contact.whatsapp.verified`) | Renders ONLY when verified | None | Public | Hidden when unverified; no fake phone numbers | Implemented |

## 2. Navigation, Submenus & Orphan/Alias Check

| Navigation Element | Desktop Location | Mobile Drawer Location | Targets / Submenus | Orphan Status | Implementation Status |
|---|---|---|---|---|---|
| Logo | Header left | Drawer top | `#home` | Valid | Implemented |
| Home | Header nav | Drawer list | `#home` | Valid | Implemented |
| About (dropdown) | Header nav + toggle | Drawer nested list | `#about`, `#why-swimora`, `#gallery` | Valid | Implemented |
| Programmes (dropdown) | Header nav + toggle | Drawer nested list | `#find-your-programme`, `#programmes`, `#coaching`, `#programme-<all 7>` | Valid | Implemented |
| Schedule | Header nav | Drawer list | `#schedule` | Valid | Implemented |
| Fees | Header nav | Drawer list | `#fees` | Valid | Implemented |
| Contact | Header nav | Drawer list | `#contact` | Valid | Implemented |
| Enquire now | Header pill CTA | Drawer footer | `#contact` | Valid | Implemented |
| Staff Portal | Footer / `#staff` redirect | Drawer footer | `/staff` (`ErpApp`) | Valid (was modal, upgraded to full protected `/staff/*` route) | Implemented |
| Alias `#programs` | Hidden span in `ProgramsSection` | N/A | Maps to `#programmes` | Legacy alias preserved | Implemented |
| Alias `#facilities` | Hidden span in `TrainersFacilitiesSection` | N/A | Maps to `#coaching` | Legacy alias preserved | Implemented |
| Alias `#membership` | Hidden span in `MembershipSection` | N/A | Maps to `#fees` | Legacy alias preserved | Implemented |
| Alias `#staff` | Hash listener in `App.tsx` | N/A | Navigates to `/staff` | Legacy alias preserved | Implemented |
| Unverified social/phone/email | `ContactSection` / `Footer` | N/A | Omitted cleanly when `verified: false` | Safe (zero inert links) | Implemented |

## 3. Protected Staff Control Panel Routes (`/staff/*`)

| Route | Component | ERP Module | Required Permission | Data Scope | Key Operations | Acceptance Test | Status |
|---|---|---|---|---|---|---|---|
| `/staff/login` | `ErpAuthGate` | Auth | Public (unauth) | N/A | Named email+password login or one-time Super Admin bootstrap | No default password; bootstrap disabled after first user | Implemented |
| `/staff/accept-invite` | `ErpAuthGate` | Auth | Valid invite token | N/A | Activate invited staff account with strong password | Expired/used token rejected | Implemented |
| `/staff` (or `/staff/overview`) | `OverviewPage` | `overview` | `overview:read` | `assigned` / `all` | IST date, KPI cards, today's sessions, needs attention, recent activity | Totals match all 6 reports across date boundaries | Implemented |
| `/staff/admissions` | `AdmissionsPage` | `admissions` | `admissions:read/create/edit/approve` | `own` / `assigned` / `all` | Inbox subtabs, assign owner, follow-ups, history, confirmed duplicate merge, convert to member | Call alone never activates a plan; merge requires confirmation | Implemented |
| `/staff/members` | `MembersPage` | `members` | `members:read/create/edit/archive` | `assigned` / `all` | Directory, register member + guardian/payer, profile, enrol/renew, revocable QR pass, attendance, payments | 1 guardian -> 2 swimmers without merging; concurrent last-seat enrol -> 1 wins | Implemented |
| `/staff/programmes` | `ProgrammesPage` | `programmes` | `programmes:read/create/edit/approve` | `all` | Programmes, plans, fee versions (propose -> approve -> publish) | Editing fee version never rewrites historical terms | Implemented |
| `/staff/calendar` | `CalendarPage` | `calendar` | `calendar:read/create/edit/approve` | `assigned` / `all` | Day/Week/Agenda views, closures, corporate events lifecycle, Calendly consultations + review queue | Trainer sees assigned only; exclusive corporate booking conflict rejected; Calendly reschedule leaves 1 appointment | Implemented |
| `/staff/checkin` | `CheckinPage` | `checkin` | `checkin:read/create/approve` | `assigned` / `all` | Camera QR scanner + denied fallback, manual lookup, accepted list, review queue, attendance corrections | Active/expired/inactive/revoked/wrong-batch/duplicate outcomes verified | Implemented |
| `/staff/finance` | `FinancePage` | `finance` | `finance:read/create/approve/export` | `all` (status-only for Reception) | Charges, manual split receipts, balances, online checkout/reconciliation, reversal request & separate approval | Trainer blocked; requester cannot approve own reversal; webhook replay posts once | Implemented |
| `/staff/communications` | `CommunicationsPage` | `communications` | `communications:read/create/edit/approve` | `all` | WhatsApp templates, consent, announcements with audience preview, outbox retries, 3–5 day reminder config (disabled) | Opt-out suppresses; renewal cancels stale reminders; outage preserves attendance | Implemented |
| `/staff/documents` | `DocumentsPage` | `documents` | `documents:read/create/edit/approve` | `all` | Private upload, extraction preview, redaction, audience classification, approve/publish/archive, AI test bench | Private quote/SOP/prompt injection never leaked; archive stops retrieval | Implemented |
| `/staff/reports` | `ReportsPage` | `reports` | `reports:read`, `reports:export` | `assigned` / `all` | 6 standard reports + URL filters + gated CSV export | Reconciles to Overview; export denied without `reports:export` | Implemented |
| `/staff/settings` | `SettingsPage` | `settings` | `settings:read/configure` | `all` | Users & invites, Custom Role Builder, timezone/QR/reminder policies, feature flags, provider health (masked secrets), audit log | Admin cannot self-elevate or view secrets; last Super Admin protected | Implemented |
