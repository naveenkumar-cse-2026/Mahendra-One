# Technology Stack — Live AI Classroom PRO

Verified directly from `package.json`, `public/index.html`, `public/js/`, `api/index.js`, `server.ps1`, and `supabase/migrations/`:

| Layer | Technology / Library | Purpose in Project |
|---|---|---|
| **Frontend Core** | HTML5, CSS3, Vanilla JavaScript (ES Modules) | Zero-build-step SPA (`app.js`, `store.js`, `ui.js`, `views-*.js`) |
| **Styling & Design** | Tailwind CSS (CDN), Alata, Instrument Sans, Spline Sans Mono | iOS Light Blue Glass UI (`#F0F8FF`, `#4A90E2`, `#2563EB`) |
| **Client Document & AI** | PDF.js `3.11.174`, Tesseract.js `5`, SheetJS (`xlsx` `0.20.3`) | In-browser PDF viewing, image OCR, and Excel `.xlsx/.xls` parsing |
| **Cloud Backend** | Node.js `>=18.x` (Vercel Serverless Functions) | `api/index.js` & `api/[...path].js` REST API, auth, cron & AI proxy |
| **Local Backend** | Windows PowerShell + `.NET HttpListener` (`server.ps1`) | Offline/local Windows server via `Start-LiveClassroom.bat` on port `8080` |
| **Database** | Supabase PostgreSQL (`@supabase/supabase-js` `^2.119.2`) | Persistent relational tables (`001`–`009` migrations), RLS & Realtime |
| **File Storage** | Supabase Storage (`classroom-assets` bucket) | Study materials, PDFs, and timetable image hosting |
| **Notifications** | `web-push` `^4.0.0` (VAPID), Vercel Crons | Browser & Android Chrome Web Push + In-App notifications |
| **AI Integration** | Google Gemini API (configurable via `GEMINI_API_KEY`) | Server-side AI Tutor, quiz generation & academic analysis |
| **Fallback Stores** | Upstash Redis / Vercel KV, `/tmp`, `data/db.json` | Multi-tier persistence fallback for zero-config local startup |
