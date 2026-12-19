# TASQ-ONE — Terms & Conditions (Acceptable Use Policy)

**Last Updated:** August 31, 2026

This document sets out the specific conditions under which TASQ-ONE may be used. It works alongside (and does not replace) our **Terms of Service** — read both together. Where the two conflict, the Terms of Service governs contractual matters, and this document governs day-to-day usage conduct.

> ⚠️ **Legal note:** Draft for legal review before publishing.

---

## 1. Conditions of Access

### 1.1 Company Registration Condition

Only one Workspace should be registered per legitimate company/organization. Registering multiple Workspaces to abuse free-tier limits (e.g., to exceed the 5-member Free Starter Pilot cap by splitting one team across several Workspaces) is not permitted.

### 1.2 Invite-Only Team Membership

- Team members join a Workspace **exclusively** through a valid invite from an Admin or Manager of that Workspace.
- Sharing your personal invite link or account credentials with someone else to gain unauthorized access is prohibited.
- Attempting to guess, forge, or reuse an expired/already-used invite token is prohibited and may be treated as an attempted security breach.

### 1.3 Role Conduct

- **Admins** are responsible for accurately assigning roles (Admin/Manager/Employee, and Guest where enabled) based on actual organizational authority — assigning elevated roles to gain unauthorized system access for someone is a violation.
- **Managers** may only invite team members as Employees, per the platform's enforced hierarchy — this is both a technical and a conduct rule.
- **Employees** must not attempt to access data, dashboards, or actions reserved for Manager/Admin roles, including by circumventing the application's role-based routing.
- **Guests** (when `guest_access` is enabled) are restricted to explicitly invited channels/projects and must not attempt to enumerate organization directories or access internal employee/manager/admin workspaces.

---

## 2. Content Conditions

You may not upload, submit, or generate through TASQ-ONE (including via the AI features) any content that:

- Is illegal under Indian law or the law of your jurisdiction.
- Infringes on any third party's intellectual property, privacy, or other rights.
- Contains malware, malicious scripts, or content designed to exploit the Service or other users.
- Is defamatory, harassing, hateful, or discriminatory toward any individual or group.
- Impersonates another person or organization without authorization.

Admins are responsible for their organization's overall content conduct and for taking reasonable steps to prevent misuse by their team members.

---

## 3. Fair Use of AI Features

- The "Enhance with AI" and workload-suggestion features are subject to rate limits (per organization) to keep the Service sustainable on shared infrastructure.
- Do not attempt to use the AI feature for purposes unrelated to task management (e.g., as a general-purpose chatbot, to generate unrelated content, or to extract/probe the underlying AI system's configuration).
- AI-generated output is a suggestion, not a guarantee of accuracy — you remain responsible for reviewing task details before acting on them.

---

## 4. System Integrity Conditions

You must not:

- Attempt to bypass rate limits, authentication, or role-based access controls by any technical means.
- Send automated, high-volume requests to the Service outside of normal human usage patterns, except through any officially published API with prior authorization.
- Attempt to access, scrape, or extract data belonging to another organization's Workspace.
- Introduce any code, script, or file intended to disrupt, damage, or gain unauthorized access to the Service or its infrastructure.

Violation of this section may be treated as a security incident and reported to relevant authorities where applicable, in addition to account termination.

---

## 5. Third-Party Integrations Condition

If your organization enables optional integrations (e.g., Slack webhook notifications, or future OAuth connectors/outgoing webhooks):

- You are responsible for the security of any webhook URL, API key, or credential you configure.
- You confirm you have the right/authorization to send TASQ-ONE notifications to the connected third-party service (e.g., your own organization's Slack workspace).
- Configuring webhook or integration URLs pointing to internal/private networks, localhost, or cloud metadata endpoints is strictly prohibited and blocked technically.
- We reserve the right to disable an integration that is being misused (e.g., to send notifications to an unauthorized destination or trigger automated loops).

### 5.1 Communication & Ephemeral Media Conduct (Feature-Flagged Surfaces)
When team messaging, rich-text docs, or ephemeral audio/video huddles/clips are enabled for an organization:
- Do not send spam, harassment, malicious scripts, or unauthorized automated floods across channels or DMs.
- Ephemeral clips auto-delete from TASQ-ONE servers after playback completion by all recipients or TTL expiry, but recipients retain physical control over their own screens/devices; users must obtain consent before sharing sensitive audio/video and must not use huddles or clips to distribute unlawful content.
- Project imports (CSV, Jira JSON, Trello JSON) and recurring task schedules are capped per organization (`500` rows per import batch, `25` recurring rules per organization) to ensure platform stability; users must only import data they are authorized to process.
- Saved filter email digest subscriptions are capped at `5` active subscriptions per user and `50` digest items per email to respect transactional messaging limits.
- Scheduled analytics report digests (`report_schedules`) and custom report exports are subject to role-based visibility and organization rate limits.
- Public API keys, automation rules (capped at `50` rules per org with loop-depth guards), and webhook endpoints must not be configured to target internal/private network ranges or execute infinite trigger loops.
- Team Chat messages (`4,000` char limit, `30/min` rate limit) and guest invitations (`90`-day max expiry) are subject to Workspace Admin moderation, reporting, and channel retention policies.
- Docs & Wiki pages and Whiteboards must not be used to store executable scripts, malicious payloads, or unauthorized third-party copyrighted materials; HTML payloads are automatically sanitized server-side.
- Ephemeral clips are capped at `25 MB`, `5 min` (audio) / `3 min` (video), and `72h` max TTL; users acknowledge that while TASQ-ONE permanently deletes clips from its servers, recipients retain physical control over their own screens/devices.
- Organization Admins configuring `enterprise_security` policies (IP allowlists, MFA enforcement, custom roles, retention windows, SSO/SCIM settings) are responsible for maintaining accurate CIDR ranges and avoiding self-lockout.
- AI Parity (`ai_parity`) outputs are advisory summaries and drafts generated from organization-authorized tasks, docs, and messages; users must verify critical decisions and must not attempt prompt-injection attacks.
- Service Desk (`service_desk`) SLA targets and support queues are configured by Organization Admins/Managers; internal agent notes must remain professional and strictly scoped to support triage.

---

## 6. Consequences of Violation

Depending on severity, violations of these conditions may result in:

1. A warning and request to correct the behavior.
2. Temporary suspension of the offending account or the entire Workspace.
3. Permanent termination of access, per Section 10 of the Terms of Service.
4. Where the violation involves unauthorized access or attempted security compromise, we reserve the right to pursue legal remedies and report the conduct to relevant authorities.

---

## 7. Reporting Violations

If you observe another user (including someone in your own organization) violating these conditions, report it to [tasqoneworkos@gmail.com](mailto:tasqoneworkos@gmail.com).

---

## 8. Relationship to Other Documents

This Acceptable Use Policy should be read together with:

- **Terms of Service** — the overarching contract governing your use of TASQ-ONE.
- **Privacy Policy** — how we handle your data.
- **Security Policy** — how we protect your data technically.
- **Subscription & Service Level Agreement** — commercial terms for paid tiers.

---

## 9. Contact

**Email:** [tasqoneworkos@gmail.com](mailto:tasqoneworkos@gmail.com)
**Location:** Delhi / Pune, India
