# BeastArena subscriber registration website

A responsive, dark gaming-themed public registration website. Submissions are saved to Google Sheets; screenshot files are stored in a private Google Drive folder. There is no separate admin dashboard.

## Files
- `index.html`, `styles.css`, `app.js`: public website
- `Code.gs`: Google Apps Script backend

## 1. Create the Google Sheet
1. Create a new Google Sheet named `BeastArena Registrations`.
2. Copy the spreadsheet ID from its URL: `https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`.
3. Keep the sheet private; share it only with trusted admins.

## 2. Create private screenshot storage
1. In Google Drive, create a folder named `BeastArena Subscriber Proofs`.
2. Do not make the folder public. Only the Google account running the Apps Script should own/access it.
3. Copy the folder ID from the folder URL.

## 3. Deploy the backend
1. Visit https://script.google.com and create a new Apps Script project.
2. Replace the starter code with the contents of `Code.gs`.
3. In `CONFIG`, set `SPREADSHEET_ID`, `SHEET_NAME`, and `DRIVE_FOLDER_ID`.
4. Save. Run `getSheet_` once from the editor and authorize Google Sheets/Drive permissions when prompted.
5. Click **Deploy → New deployment → Web app**.
6. Set **Execute as: Me**. Set **Who has access: Anyone** (the public form needs to submit without a Google login), then deploy.
7. Copy the Web App URL ending in `/exec`.

## 4. Connect the website
1. Open `app.js`.
2. Replace `PASTE_YOUR_GOOGLE_APPS_SCRIPT_WEB_APP_URL_HERE` with the deployed `/exec` URL.
3. Upload the website files to a static host such as Netlify, Cloudflare Pages, or GitHub Pages. Use HTTPS.

## 5. Manage registrations
The script creates a `Registrations` tab and these columns: Submitted At, Full Name, Email, YouTube Channel Name, YouTube Channel URL, Country, Discord Username, Screenshot (Private Drive), Verification Status, Admin Notes.

Set Verification Status to `Pending`, `Approved`, or `Rejected` in the sheet. The screenshot URL is private and accessible only to accounts with Drive permission. Share the Drive folder with trusted reviewers if they need to inspect screenshots.

## Important security notes
- Never ask for a Google/YouTube password, OTP, recovery code, or account access.
- A screenshot is evidence for manual review, not cryptographic proof; it can be edited. Do not promise automatic verification.
- Because the web app is publicly callable, add Google reCAPTCHA or another anti-spam/rate-limit layer before promoting the site widely. Apps Script quotas also apply.
- The current version stores screenshot links privately and does not send confirmation emails.
- Publish a privacy notice and define how long you retain registrations. Provide a contact method for deletion requests.
- For production, consider adding duplicate-submission checks and server-side rate limiting.
