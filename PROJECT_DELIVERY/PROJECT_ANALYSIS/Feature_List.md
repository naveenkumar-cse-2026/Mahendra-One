# Feature List — Live AI Classroom PRO

1. **Role-Based Authentication & Session Security**
   - Separate `#auth` (Student Sign In / Registration) and `#admin/login` (Administrator) portals plus `/api/auth/staff/login`.
   - PBKDF2-HMAC-SHA256 hashing (100,000 iterations, 16-byte salt) and `sess_*` bearer tokens (`X-Auth-Token`).
   - Verified Register Number binding preventing duplicate claims or arbitrary student changes.

2. **Daily Attendance System (9:00 AM IST Publishing)**
   - Class & Section filtering with once-per-day attendance (`PRESENT` / `ABSENT`) per student.
   - Mark All Present / Mark All Absent, Edit Saved Attendance, and unique `(student_id, date)` database constraint.
   - Server-enforced `Asia/Kolkata` (IST) 9:00 AM automatic visibility rule for students.

3. **SheetJS Excel Import (Attendance & Exam Marks)**
   - Supports `.xlsx` and `.xls` workbooks with worksheet selector and dynamic column mapping.
   - Pre-import validation preview showing Valid, Unmatched Register Numbers, Duplicates, and Error counts before Admin confirmation.

4. **25-Tool AI Classroom Hub**
   - Server-side Google Gemini integration (`/api/ai/execute`, `/api/ai/status`) with fallback model support.
   - Persistent conversation threads (`ai_conversations`, `ai_messages`), quiz attempt tracking, and daily usage limits (`0/40 today`).
   - Client-side **PDF.js** document reading and **Tesseract.js** OCR for Scan & Solve.

5. **Study Materials Vault, Timetable & Campus Notices**
   - Upload and stream study PDFs/documents via Supabase Storage (`302` signed/public redirects via `/api/download`).
   - Official CSE 1-A timetable grid + timetable image viewer, live class countdowns in IST, and emergency campus alert broadcast.

6. **Smart Notification Center (Web Push + In-App)**
   - VAPID Web Push subscriptions (`/api/push/subscribe`, `/api/push/test`) and daily Vercel Cron (`/api/notifications/cron`) for exam and assignment reminders.

7. **Supabase Egress & Performance Optimization**
   - Lightweight `80B` `/api/version` polling before fetching full `/api/state`.
   - Selective column queries, debounced search, and component cleanup on route transitions.
