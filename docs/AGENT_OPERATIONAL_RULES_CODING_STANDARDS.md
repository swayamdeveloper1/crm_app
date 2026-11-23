# Agent Operational Rules & Coding Standards

## Enterprise Service Request Management System (SRMS)

**Purpose:** This document defines the strict engineering guidelines and
behavioral protocols that any AI Agent, Developer, or Automated System
working on this codebase must always follow.

These rules are binding for code-generation, modification, review, and
execution tasks.

------------------------------------------------------------------------

## Rule 1: Mandatory Rate Limiting & DDoS Protection

**Protocol:** - Always apply rate limiting on API endpoints so the
system is cost-efficient, prevents resource exhaustion, and is protected
against DDoS attacks. - Apply a global API limiter to `/api/*`. - Apply
a strict limiter to `/api/v1/auth/*`, for example, a maximum of 5 failed
attempts per 15 minutes.

## Rule 2: Token-Efficient, Concise & Reusable Code

**Protocol:** - Always generate only necessary code. Never write
bloated, redundant, or unnecessary lines. - Keep code highly modular and
reusable across the codebase. - If a function or component can be
implemented in 10 lines, do not write 50 lines for it merely to inflate
the codebase or waste tokens.

## Rule 3: Zero Credential & Secret Leaks

**Protocol:** - Always inspect code and configuration to prevent leaking
sensitive variables, API keys, database URLs, or credentials from `.env`
files or external services. - Sanitize all error messages returned to
clients. - Never expose raw database exceptions or internal stack traces
to clients.

## Rule 4: No Unnecessary Overexplanation & Clean UI

**Protocol:** - Keep agent responses concise and direct unless detailed
explanation is explicitly requested. - Keep the UI modern and clean. -
Avoid unnecessary decorative lines, clutter, and superfluous filler
text.

## Rule 5: Strict Prohibition of Auto-Feeding / Seeding in Production

**Protocol:** - Strictly forbid automatic data feeding or seeding in
production environments. - Seeding scripts are restricted to local
development (`NODE_ENV === 'development'`). - Enforce environment safety
guards.

## Rule 6: Mandatory Dark/Light Mode Toggle & Full Mobile Responsiveness

**Protocol:** - Provide a global Dark Mode / Light Mode toggle. -
Persist the selected theme in `localStorage` across the entire
application. - Ensure complete mobile responsiveness across all viewport
ranges: - Below 640px - 640px--1024px - Above 1024px - Keep component
CSS colocated with the component (`.jsx` and `.css` in the same
folder). - Do not put component styles in `index.css`.

## Rule 7: GitIgnore Protection for Secrets, Scripts & Uploads

**Protocol:** - Ensure `.gitignore` explicitly blocks: - `.env` files -
`node_modules` - Sensitive provisioning scripts (for example,
`createSuperAdmin.js`) - User uploads and media

## Rule 8: Mandatory Implementation Plan & Walkthrough

**Protocol:** - Before the first file change on any execution task, send
an implementation plan covering: - Goal - Files to be changed - Steps -
Verification - After the task finishes, send a standalone walkthrough
explaining: - What changed - Where it changed - How it was verified - If
more than one reasonable implementation approach exists, stop after
presenting the plan and wait for approval. - If the request already
specifies the approach, state the plan and then implement it.

## Rule 9: Absolute Prohibition of Browser Alerts & Confirms

**Protocol:** - Never use `window.alert()`, `window.confirm()`, or
browser prompts. - Always use custom in-app confirmation modals or
banners.

## Rule 10: Zero Input Placeholders

**Protocol:** - Never use `placeholder="..."` attributes in inputs or
textareas. - Use explicit labels and field hints instead.

## Rule 11: Update `memory.md` After Every Execution

**Protocol:** - When an execution task finishes, append a short factual
section to `memory.md` at the repository root. - Record: - Date - What
changed and why - Constraints to preserve - Files touched - Never write
secrets, passwords, or `.env` values into `memory.md`. - Do not rewrite
unrelated sections.

------------------------------------------------------------------------

## Mandatory Agent Execution Checklist

Before changing files: - \[ \] Read this rules document and the
project's existing instructions. - \[ \] Inspect the relevant existing
code and configuration. - \[ \] State the implementation plan: goal,
files, steps, and verification. - \[ \] If multiple reasonable
approaches exist, pause for approval before editing.

During implementation: - \[ \] Keep code concise, modular, and
reusable. - \[ \] Apply API rate limiting, including stricter
authentication limits. - \[ \] Protect secrets and sanitize
client-facing errors. - \[ \] Prevent production seeding and guard seed
scripts for development only. - \[ \] Maintain global theme support and
responsive layouts. - \[ \] Keep component CSS colocated; do not add
component styles to `index.css`. - \[ \] Keep secrets, provisioning
scripts, dependencies, and user uploads out of Git. - \[ \] Use custom
in-app dialogs instead of browser alerts/confirms. - \[ \] Do not use
input or textarea placeholder attributes.

After implementation: - \[ \] Verify the changes with appropriate tests,
builds, and/or manual checks. - \[ \] Append a factual execution note to
the repository-root `memory.md`. - \[ \] Provide a concise walkthrough
stating what changed, where, and how it was verified.

## Source fidelity note

This Markdown file transcribes and organizes the uploaded **Agent
Operational Rules & Coding Standards (rules.md)** PDF. The requirements
above preserve the source's rules and examples; the checklist
consolidates those requirements into an agent workflow without
introducing additional application features.
