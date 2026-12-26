# MAHENDRA ONE — Safe Supabase Migration Plan

> **IMPORTANT:** No changes have been made to the active Supabase project, tables, storage buckets, or `.env` credentials. The live application remains connected to your existing Supabase database until you authorize cutover with new credentials.

---

## 1. Current Supabase Inventory

### 1.1 Database Tables & Relationships (`supabase/migrations/001`–`009`)
| Migration File | Tables | Purpose |
|---|---|---|
| `001_initial_schema.sql` | `app_state`, `app_auth`, `app_sessions` | Singleton JSON state (`revision`, `students`, `teachers`, `materials`, `notices`, `settings`), PBKDF2-SHA256 credential hashes, and active bearer tokens |
| `002_enable_realtime_and_rls.sql` | RLS & Realtime publications | Enables Row Level Security and `supabase_realtime` publication on `app_state` |
| `003_official_cse_1a_timetable.sql` | `courses`, `faculty`, `class_timetable` | Official CSE 1-A courses, faculty assignments, and weekly timetable slots |
| `004_sms_reminder_system.sql` | `exams`, `personal_reminders`, `sms_templates`, `sms_logs` | Examination schedules, personal reminders, notification templates, and logs |
| `005_ai_hub_tables.sql` | `ai_conversations`, `ai_messages`, `ai_generated_content`, `ai_quiz_attempts`, `ai_usage_logs`, `ai_document_embeddings`, `ai_user_preferences` | Persistent 25-tool AI Hub history, quiz results, daily usage quotas, and preferences |
| `006_push_and_chat_threads.sql` | `push_subscriptions`, `in_app_notifications` | Web Push VAPID device endpoints and in-app notification feed |
| `007_academic_monitoring.sql` | `academic_attendance`, `academic_marks`, `academic_audit_logs`, `academic_reports` | Student attendance records, exam marks, audit logs, and AI performance reports |
| `008_register_number_excel_imports.sql` | `academic_import_history`, `academic_attendance_summaries` | SheetJS Excel import history and Register Number–mapped attendance summaries |
| `009_daily_attendance_system.sql` | Daily attendance schema & 9:00 AM IST rules | Unique `(student_id, date)` constraint and `Asia/Kolkata` 9:00 AM student publish rules |

### 1.2 Storage Buckets
- **`classroom-assets`**: Stores uploaded study materials (PDFs, docs, images) and `timetableImage`, served via `/api/upload-url` and `/api/download` (`302` redirect).

### 1.3 Codebase References
- **Backend (`api/index.js`):** `getSupabase()`, `supabaseGetVersionOnly()`, `supabaseGet()`, `supabaseSet()`, `supabaseGetSession()`, `supabaseSetSession()`, `supabaseDeleteSession()`, `/api/upload-url`, `/api/download`, `/api/supabase/status`.
- **Frontend (`public/js/store.js`):** `_initSupabaseRealtime()` subscribing to `app_state_realtime_channel` via public `SUPABASE_URL` + `SUPABASE_KEY` fetched from `GET /api/config`.

### 1.4 Environment Variables Required
- `SUPABASE_URL`
- `SUPABASE_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) — public anon key
- `SUPABASE_SERVICE_KEY` (or `SUPABASE_SECRET_KEY`) — backend-only service role key (never exposed to frontend)

---

## 2. Step-by-Step Safe Migration Plan (Zero Data Loss)

### Step A — Full Backup of Existing Supabase Project (Read-Only)
1. **Schema & Data Dump** via Supabase CLI or `pg_dump`:
   ```bash
   pg_dump "$OLD_SUPABASE_DB_URL" --schema=public --no-owner --no-acl -f mahendra_one_full_backup.sql
   ```
2. **Verify JSON State Backup:** Save a copy of `GET /api/state` (authenticated as Admin) as `state_backup.json`.
3. **Storage Backup:** Download all objects from the `classroom-assets` bucket using Supabase CLI or Storage API into a local backup folder.

### Step B — Provision New Supabase Project
1. Create the new Supabase project and record its **Project URL**, **Anon Key**, and **Service Role Key**.
2. Apply migrations `001` through `009` in order (`supabase/migrations/001_initial_schema.sql` → `009_daily_attendance_system.sql`), or restore `mahendra_one_full_backup.sql`.
3. Create the `classroom-assets` Storage bucket and upload all backed-up files preserving identical object paths.
4. Enable **Supabase Realtime** on `app_state` (verified in `002_enable_realtime_and_rls.sql`).

### Step C — Authentication & Session Considerations
- **Zero Password Reset Needed:** Student, Staff, and Admin credentials use custom **PBKDF2-HMAC-SHA256** hashes stored in `public.app_auth` (not Supabase Auth `auth.users`), so all existing passwords migrate intact with the `app_auth` table.
- **Sessions (`app_sessions`):** Keep `SESSION_SECRET` identical in `.env` / Vercel if you want active bearer tokens to persist; otherwise users simply sign in again cleanly.

### Step D — Record Count Verification (Before Cutover)
Run on **both** Old and New databases and confirm exact equality:
```sql
SELECT 'app_state' AS tbl, COUNT(*) FROM public.app_state
UNION ALL SELECT 'app_auth', COUNT(*) FROM public.app_auth
UNION ALL SELECT 'academic_attendance', COUNT(*) FROM public.academic_attendance
UNION ALL SELECT 'academic_marks', COUNT(*) FROM public.academic_marks
UNION ALL SELECT 'academic_import_history', COUNT(*) FROM public.academic_import_history
UNION ALL SELECT 'ai_conversations', COUNT(*) FROM public.ai_conversations
UNION ALL SELECT 'push_subscriptions', COUNT(*) FROM public.push_subscriptions
UNION ALL SELECT 'in_app_notifications', COUNT(*) FROM public.in_app_notifications;
```

### Step E — Environment Cutover & Rollback Strategy
1. **Cutover:** Update `SUPABASE_URL`, `SUPABASE_KEY`, and `SUPABASE_SERVICE_KEY` in Vercel Project Settings (and local `.env`), then redeploy.
2. **Smoke Test:** Verify `/api/health`, `/api/supabase/status`, Admin Login, Student Login, Study Vault file download (`/api/download`), and Daily Attendance.
3. **Rollback Plan:** Keep the old Supabase project active and unmodified for at least 7 days. If any issue occurs, revert the 3 environment variables in Vercel to the previous values and redeploy — zero data loss.
