"""Scene list for the MaterialTrack CRM demo video: one entry per scene.

kind "card"   -> a branded title/closing card drawn by _build_frames.py
kind "screen" -> a screenshot of the prototype, after running `js` in the page
"""

SCENES = [
    {"id": "01_intro", "kind": "card",
     "title": "MaterialTrack CRM",
     "caption": "Sales intelligence for project-materials traders",
     "card_lines": ["Pipes · Fittings · Valves · Safety · Plumbing fixtures · MEP",
                    "Visits → Projects → Opportunities → Quotations → Repeat orders"],
     "text": "Meet MaterialTrack, a CRM built for traders of project materials: pipes, fittings, valves, "
             "safety gear and plumbing fixtures. Here is a quick tour."},

    {"id": "02_dashboard_daily", "kind": "screen", "js": "go('dashboard'); dashTab='daily'; render()",
     "title": "Sales Dashboard · Daily",
     "caption": "Visits done and planned, new leads, quotations sent, due follow-ups",
     "text": "The sales manager starts the day here: visits done and planned, new leads, quotations sent, "
             "and every follow-up that is due or overdue."},

    {"id": "03_dashboard_monthly", "kind": "screen", "js": "dashTab='monthly'; render()",
     "title": "Sales Dashboard · Monthly",
     "caption": "Pipeline, weighted forecast, sales won, conversion ratio, loss reasons",
     "text": "The monthly view shows open pipeline, a forecast weighted by stage probability, sales won, "
             "the conversion ratio, and exactly why deals were lost."},

    {"id": "04_dashboard_territory", "kind": "screen", "js": "dashTab='territory'; render()",
     "title": "Sales Dashboard · Territory",
     "caption": "Vadodara · Ahmedabad · Surat · Mumbai · Pune",
     "text": "The territory view compares Vadodara, Ahmedabad, Surat, Mumbai and Pune on sales won, "
             "open opportunities, visits and quotations."},

    {"id": "05_account360", "kind": "screen", "js": "dashTab='daily'; go('account/a1')",
     "title": "Account 360",
     "caption": "Rank, credit and terms, 12-month buying by category, cross-sell gaps",
     "text": "Account three-sixty puts a customer on one page: rank, credit limit, payment terms, "
             "twelve months of buying by category, and the cross-sell gaps."},

    {"id": "06_contacts", "kind": "screen", "js": "go('contacts')",
     "title": "Contacts & Buying Roles",
     "caption": "Decision maker · Approver · Influencer · End user — WhatsApp in one tap",
     "text": "Every contact is tagged as decision maker, approver, influencer or end user, because each "
             "needs a different sales approach. WhatsApp is one tap away."},

    {"id": "07_project", "kind": "screen", "js": "go('project/p1')",
     "title": "Project Detail",
     "caption": "Stage tracker and material potential by category",
     "text": "Projects are the heart of the system. Each tracks its stage, consultant, contractor, "
             "and material potential by category, so pipeline is visible early."},

    {"id": "08_log_visit", "kind": "screen",
     "js": "LV.topics=['Current Requirement','Competitor Material Used']; "
           "LV.out=['Need quotation','Existing vendor facing delays']; LV.photos=3; go('log-visit')",
     "title": "Log Visit · Under 2 Minutes",
     "caption": "GPS, photos, voice note, topics — outcomes create follow-ups automatically",
     "text": "In the field, a rep logs a visit in under two minutes: GPS, photos, voice note and topics. "
             "Each outcome creates its own follow-up automatically."},

    {"id": "09_followups", "kind": "screen", "js": "saveVisit(); go('followups')",
     "title": "Follow-ups",
     "caption": "Overdue · Today · This week · Later — with automatic reminders",
     "text": "Those follow-ups land here, grouped as overdue, today, this week and later, with reminders, "
             "so nothing promised at a site is forgotten."},

    {"id": "10_pipeline", "kind": "screen", "js": "go('pipeline')",
     "title": "Opportunity Pipeline",
     "caption": "Lead 10% → Qualified → Quotation 60% → Negotiation → PO → Won",
     "text": "Opportunities move across a board from lead to won, each stage carrying its probability. "
             "Marking a deal lost always asks for the reason."},

    {"id": "11_quotations", "kind": "screen", "js": "go('quotations')",
     "title": "Quotation Tracking",
     "caption": "RFQ → quotation → decision, with revisions and loss reasons",
     "text": "Quotations are tracked from RFQ to decision, with revisions, status, and loss reasons "
             "such as high price or brand preference."},

    {"id": "12_complaints", "kind": "screen", "js": "go('complaints')",
     "title": "Complaints & Service",
     "caption": "Leakage · Damage · Short supply · Wrong material · Delayed delivery",
     "text": "Complaints such as leakage, short supply or wrong material get an owner and a root cause, "
             "which protects repeat business."},

    {"id": "13_interest", "kind": "screen", "js": "go('interest')",
     "title": "Product Interest Map",
     "caption": "Which customers buy which categories — cross-sell at a glance",
     "text": "The product interest map shows which customers buy which categories, so cross-selling "
             "opportunities stand out at a glance."},

    {"id": "14_competitors", "kind": "screen", "js": "go('competitors')",
     "title": "Competitor Intelligence",
     "caption": "Pricing, lead time, strengths and weaknesses — captured on site visits",
     "text": "Competitor intelligence, captured during visits, shows each rival's pricing, lead time, "
             "strengths and weaknesses."},

    {"id": "15_mobile", "kind": "screen", "js": "go('mobile')",
     "title": "Mobile-First Field App",
     "caption": "One-touch check-in · Card scanning · WhatsApp · Offline mode",
     "text": "And it is built mobile first: one-touch check-in, business card scanning, and offline mode "
             "for sites with no signal."},

    {"id": "16_outro", "kind": "card",
     "title": "Every site visit → pipeline → repeat orders",
     "caption": "MaterialTrack CRM · Prototype with sample data",
     "card_lines": ["Ask Swayam Solutions for a live demo"],
     "text": "MaterialTrack turns every site visit into pipeline, quotations and repeat orders. "
             "Talk to Swayam Solutions for a live demo."},
]
