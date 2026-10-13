# 🎓 AWS Student Builder Groups — Certificate Sender

Personalized certificate generator and email delivery web app for the **AWS Student Builder Group at JIS University**.

Generates official meetup attendee certificates directly from the official AWS PDF template using the exact **Calibri** typography and delivers them with high-resolution PDF attachments from `awssbg.jisu@gmail.com`.

---

## ✨ Features

- **Official Certificate Templates**: Stamps attendee name & university onto the authentic vector PDF certificate templates (Purple & Green variants).
- **Exact Typography**: Uses Calibri font via `pdf-lib` and `@pdf-lib/fontkit` matching the official certificate layout.
- **Custom Email Message Editor**: Customize email subject and email body with dynamic tags (`{name}`, `{university}`, `{group}`) and live email rendering preview.
- **Live PDF & Email Previews**: Instant in-browser preview modal to proof certificates before dispatch.
- **Direct PDF Download**: Download stamped certificates without sending emails.
- **Single Attendee Send**: Fast individual certificate dispatch.
- **Bulk CSV Delivery**: Drag-and-drop attendee roster upload with real-time SSE progress streaming.
- **Duplicate Prevention & Sent Log**: Persistent audit record blocking duplicate sends.
- **Vercel Serverless Ready**: Configured for seamless deployment on Vercel with zero cold-storage issues.

---

## 🚀 Deployment to Vercel

1. **Push to GitHub**:
   Ensure this repository is pushed to your GitHub account (`https://github.com/karanray06/AWSSBG`).

2. **Import into Vercel**:
   - Go to [vercel.com](https://vercel.com) and click **"Add New Project"**.
   - Select your **`AWSSBG`** GitHub repository.

3. **Configure Environment Variables**:
   In the Vercel project settings under **Environment Variables**, add:
   - `GMAIL_USER`: `awssbg.jisu@gmail.com`
   - `GMAIL_APP_PASSWORD`: Your 16-character Google App Password (`pjsqgbdlhebprwbn`)
   - `ADMIN_PASSWORD`: `AWSSBG@JISU26-27`

4. **Deploy**:
   Click **Deploy**. Vercel will build and host your app with global serverless endpoints!

---

## 💻 Local Development

### 1. Configure Environment
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
Add your credentials:
```env
GMAIL_USER=awssbg.jisu@gmail.com
GMAIL_APP_PASSWORD=your-16-char-app-password
PORT=3000
```

### 2. Install & Run
```bash
npm install
npm start
```
Visit **http://localhost:3000** in your browser.

---

## 📁 Project Structure

```
├── api/
│   └── index.js             # Vercel serverless function entrypoint
├── fonts/
│   ├── calibri.ttf          # Official Calibri Regular font
│   └── calibrib.ttf         # Official Calibri Bold font
├── lib/
│   ├── log.js               # Serverless-safe audit log
│   ├── mailer.js            # Gmail SMTP delivery with inline logo
│   └── pdf-generator.js     # Native PDF customization with pdf-lib
├── public/
│   ├── app.js               # Client application logic & SSE handler
│   ├── aws-sbg-logo.png     # Official AWS Student Builder Group logo
│   ├── index.html           # UI with theme switcher & preview modals
│   ├── sample-attendees.csv # Sample attendee roster
│   └── styles.css           # Certificate-themed architectural grid UI
├── templates/
│   ├── clean-green.pdf      # Extracted Page 2 Green template
│   └── clean-purple.pdf     # Extracted Page 3 Purple template
├── server.js                # Express app & API routes
├── vercel.json              # Vercel routing & asset bundling config
└── package.json
```

---

**AWS Student Builder Group at JIS University** 🚀
