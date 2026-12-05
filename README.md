# 🎓 AWS Student Builder Group — Bulk Mailer & Code Distribution Tool
**Dronacharya College of Engineeringllege of Engineering Chapter • AWS Student Builder Group**

A secure, high-volume bulk emailer, one-time code distributor (Kiro codes, vouchers, AWS credits), and official attendee certificate generator built for the **AWS Student Builder Group at Dronacharya College of Engineering**.

Compatible with standalone Node.js and **Vercel Serverless** deployments with persistent storage powered by **Upstash Redis**.

---

## ✨ Core Features

- **🎓 Official Meetup Certificates**:
  - Stamps attendee name & university onto official vector PDF certificates (Purple & Green designs).
  - Uses exact Calibri typography matching the official AWS certificate coordinates.
  - Live PDF preview and direct PDF download without emailing.
  - Single-recipient and bulk CSV dispatch with real-time SSE progress streaming.
- **📢 Mass Email Campaigns**:
  - Send event invitations, workshop reminders, feedback forms, and hackathon updates.
  - CSV import with arbitrary column headers — all columns automatically become dynamic merge tags (e.g. `{{name}}`, `{{team}}`, `{{track}}`, `{{code}}`).
  - Pre-flight CSV validator: detects bad email formats, duplicates, and missing tags before dispatch.
  - Live previews of the first 5 rendered emails with HTML styling matching AWS branding.
  - "Send Test to Myself" single-click verification.
  - "Dry-Run" simulation mode to proof the entire campaign without sending real emails.
- **🔑 One-Time Code Distribution (Kiro Codes, Vouchers)**:
  - Create and manage code pools; auto-trims whitespace and rejects blanks and duplicate codes.
  - **Atomic reservation**: guarantees no code is ever assigned twice or sent to two recipients.
  - **Idempotency**: re-running a campaign gives existing recipients their already-assigned code and skips duplicate sends.
  - **Shortage guard**: blocks campaign dispatch if recipients exceed available codes, reporting the exact shortfall.
  - **Failure recovery**: automatically releases reserved codes back to the pool if email delivery permanently fails.
  - **Masked display**: codes are masked by default (`KIRO-••••••••`) in the UI with a reveal toggle. Full codes are never exposed in server logs.
  - One-click CSV export of recipient-to-code assignment mappings.
- **⚡ Serverless-First Mass Dispatch Architecture**:
  - Micro-batch dispatcher processes mass sends in chunks of 5 recipients with inter-message delays (1000–1500ms), bypassing Vercel's 10-second serverless execution limits.
  - Per-recipient state persistence (`pending`, `reserved`, `sent`, `failed`, `dry_run`).
  - Resend failed recipients only with a single click.
- **📊 Daily Gmail SMTP Quota Meter**:
  - Real-time rolling 24-hour counter tracking sent emails against personal Gmail's ~500 messages/day limit.
  - Warning banner when approaching 450 emails; automatically pauses campaigns to protect account reputation.
- **🛡️ Hardened Security**:
  - Constant-time password verification via `crypto.timingSafeEqual` over SHA-256 digests.
  - IP-based rate limiting on login (5 attempts per 5 minutes) to protect against brute-force attacks.
  - Stateless signed `HttpOnly` + `Secure` + `SameSite=Strict` session cookies with automated 24-hour expiry. Zero tokens stored in local storage or URLs.
  - Strict HTML escaping on all user-supplied merge tags to prevent XSS / HTML injection.
  - Formula injection neutralization on all exported CSVs (safely escapes leading `=`, `+`, `-`, `@`).

---

## 📋 Environment Variables

Create a `.env` file in the project root based on [`.env.example`](.env.example):

| Variable | Description | Example / Note |
|---|---|---|
| `GMAIL_USER` | Gmail account sending the emails | `your-email@gmail.com` |
| `GMAIL_APP_PASSWORD` | 16-character Google App Password | `xxxx xxxx xxxx xxxx` |
| `ADMIN_PASSWORD` | Master password to unlock the portal | `your-strong-admin-password` |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL (production/Vercel) | `https://xxxxxx.upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST Token | `AXxxxxxx...` |
| `SESSION_SECRET` | Secret key to sign session cookies (optional) | Random 32+ character string |
| `PORT` | Local HTTP port (default: 3000) | `3000` |

> [!NOTE]
> If `UPSTASH_REDIS_REST_URL` is omitted, the app automatically falls back to an offline local file/memory store (`data/awssbg-store.json`) for seamless local development.

---

## 💻 Local Development

### 1. Clone & Install
```bash
git clone https://github.com/karanray06/AWSSBG.git
cd AWSSBG
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
Open `.env` and fill in your credentials. To obtain a Google App Password:
1. Enable 2-Factor Authentication on your Google Account.
2. Go to [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Create a new App Password named "AWSSBG Bulk Mailer".
4. Paste the 16-character password into `GMAIL_APP_PASSWORD`.

### 3. Run Tests
```bash
npm test
```
Runs the automated verification suite covering security, storage migration, merge-tag rendering, CSV parsing, and atomic code pool distribution.

### 4. Start Server
```bash
npm start
```
Visit **http://localhost:3000** in your browser and enter your `ADMIN_PASSWORD` to unlock the portal.

---

## 🚀 Deployment to Vercel

1. **Push to GitHub**:
   Ensure your changes are committed and pushed to your GitHub repository.

2. **Create Upstash Redis Database**:
   - Go to [console.upstash.com](https://console.upstash.com) and create a free Redis database.
   - Copy the `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

3. **Deploy on Vercel**:
   - Go to [vercel.com](https://vercel.com) and click **"Add New Project"**.
   - Select your repository (`AWSSBG`).
   - In **Environment Variables**, add:
     - `GMAIL_USER`: `your-email@gmail.com`
     - `GMAIL_APP_PASSWORD`: `your-16-char-app-password`
     - `ADMIN_PASSWORD`: `your-strong-portal-password`
     - `UPSTASH_REDIS_REST_URL`: `https://xxxxxx.upstash.io`
     - `UPSTASH_REDIS_REST_TOKEN`: `your-upstash-token`
     - `SESSION_SECRET`: `your-random-32-char-secret`
   - Click **Deploy**.

---

## 📖 Operational Workflows

### Flow 1: Dispatching Attendee Certificates
1. Open the **Certificates** tab.
2. Choose your active theme: **Purple** (Page 3) or **Green** (Page 2).
3. **Single Attendee**: Enter student name and email. Click **View PDF** to preview, or **Email Certificate** to dispatch.
4. **Bulk Send via CSV**: Drag and drop your attendee roster CSV (columns `Name` and `Email`). Click **Generate & Email All Certificates**. Real-time SSE streaming will show progress for each recipient.

### Flow 2: Mass Email Campaigns
1. Open the **Campaigns** tab.
2. Select a pre-seeded template (e.g. *Event Invite*, *Event Reminder*, *Hackathon Update*, *Thank-you + Feedback*) or type your custom subject and body.
3. Add merge tags by clicking the tag pills (e.g. `{{name}}`, `{{university}}`, `{{team}}`, `{{track}}`).
4. Select **Attachment Mode** (`None` or `Attach Attendee Certificate PDF`).
5. Drag and drop your recipient CSV. The pre-flight validator instantly displays:
   - Valid recipient count and any row errors (bad emails, missing merge values, duplicates).
   - Live rendered email previews for the first 5 recipients.
6. Click **Send Test to Myself** to proof the email in your inbox.
7. Click **Start Mass Dispatch**. The batch runner safely delivers emails in small micro-batches with throttling delays to prevent SMTP disconnects.

### Flow 3: Distributing One-Time Kiro Codes & Vouchers
1. Open the **Code Pools** tab.
2. Enter a pool name (e.g. `Kiro Pro Hackathon Codes`) and paste your list of codes (one per line). Duplicates and whitespace are automatically purged.
3. Switch to the **Campaigns** tab, select the **Code Delivery** template, and link your code pool in the dropdown.
4. Add the `{{code}}` tag in your email body.
5. Upload your recipient roster. The engine verifies you have sufficient codes. If you have 26 people and 25 codes, dispatch is blocked with an exact shortfall notification.
6. On dispatch, codes are atomically reserved and marked sent. Re-running the campaign is completely idempotent.
7. Return to the **Code Pools** tab to view your masked allocations table (`KIRO-••••••••`), reveal codes, or export the mappings as CSV.

---

## 📮 Gmail Sending Limits & Guidelines

- **Daily Quota**: Personal Gmail accounts (`@gmail.com`) enforce a sending limit of roughly **500 messages per rolling 24-hour period**. Google Workspace accounts typically allow up to 2,000 messages/day.
- **Throttling**: The dispatcher enforces a configurable delay (default: 1,000ms–1,500ms) between emails to prevent Google SMTP servers from issuing `421 Try again later` rate-limit errors.
- **Automated Protection**: The portal tracks daily dispatched volume and automatically pauses any campaign approaching 495 sent emails to safeguard your Google Account.

---

**AWS Student Builder Group at Dronacharya College of Engineering** 🚀  
Supported by [AWS Student Programs](https://aws.amazon.com/developer/community/students/)
