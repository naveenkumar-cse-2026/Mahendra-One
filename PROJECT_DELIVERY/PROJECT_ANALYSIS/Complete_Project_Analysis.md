# Complete Project Analysis — Live AI Classroom PRO

## 1. Project Purpose & Objectives
**Live AI Classroom PRO** (`live-ai-classroom-pro`, v2.0.0) is a full-stack, role-based smart campus web platform built for **Mahendra Engineering College (CSE)** to unify academic operations, real-time student engagement, attendance and marks tracking, study material distribution, and AI-assisted learning into a single web application.

### Core Objectives
- Provide a unified portal for **Students**, **Faculty/Staff**, and **Administrators** with strict role isolation.
- Replace fragmented spreadsheets with **Register Number–mapped** Attendance and Examination Marks management (including SheetJS Excel import with preview & validation, plus Daily Attendance with 9:00 AM IST publishing).
- Deliver an integrated **25-tool AI Hub** powered by Google Gemini (with persistent conversation history and daily usage tracking) plus client-side **PDF.js** and **Tesseract.js OCR**.
- Minimize cloud bandwidth ("Supabase Egress") using lightweight `80B` `/api/version` revision polling, `302` signed storage redirects, and smart client caching.

---

## 2. Architecture Overview
Live AI Classroom PRO uses a **Three-Tier Serverless Architecture** with a dual local/cloud runtime:

1. **Presentation Layer (SPA Frontend — `public/`)**
   - Hash-based Single Page Application (`public/index.html`, `public/js/app.js`, `store.js`, `ui.js`) styled with Tailwind CSS CDN and an iOS Light Blue Glass design system (`#F0F8FF`, `#4A90E2`, `#2563EB`, `#172B4D`).
   - Role-guarded routes (`#welcome`, `#auth`, `#admin/login`, `#student/*`, `#admin/*`, `#staff/dashboard`, `#teacher/ai`).
2. **Application & Auth Layer (`api/index.js` & `server.ps1`)**
   - **Cloud Runtime:** Node.js Vercel Serverless Function (`api/index.js`, `api/[...path].js`) handling REST JSON endpoints with `X-Auth-Token` bearer sessions.
   - **Local Windows Runtime:** `Start-LiveClassroom.bat` + `server.ps1` (`.NET HttpListener` on port `8080`) for zero-dependency offline/local operation against `data/db.json` and `data/auth.json`.
   - **Security:** PBKDF2-HMAC-SHA256 password hashing (100,000 iterations + 16-byte random salt) and server-side session tokens (`sess_*` stored in `app_sessions`).
3. **Persistence & Cloud Services Layer (`supabase/`)**
   - **Primary Cloud DB:** Supabase PostgreSQL (9 SQL migrations `001`–`009`) with Row Level Security (RLS) policies and Realtime subscriptions.
   - **Fallback Persistence:** Upstash Redis / Vercel KV, `/tmp` filesystem, and bundled `data/db.json` seed data.
   - **Storage & Notifications:** Supabase Storage (`classroom-assets` bucket via `302` redirect) and Web Push (`web-push` VAPID) + In-App Notification Center.

---

## 3. Database Structure (`supabase/migrations/`)
| Migration | Tables Created / Updated | Purpose |
|---|---|---|
| `001_initial_schema.sql` | `app_state`, `app_auth`, `app_sessions` | Core JSON state, hashed credentials, and bearer session store |
| `002_enable_realtime_and_rls.sql` | RLS & Realtime publications | Enables Supabase Realtime and strict table RLS |
| `003_official_cse_1a_timetable.sql` | `courses`, `faculty`, `class_timetable` | Official CSE 1-A courses, faculty, and weekly slots |
| `004_sms_reminder_system.sql` | `exams`, `personal_reminders`, `sms_templates`, `sms_logs` | Exam schedules, reminders, notification templates & logs |
| `005_ai_hub_tables.sql` | `ai_conversations`, `ai_messages`, `ai_generated_content`, `ai_quiz_attempts`, `ai_usage_logs`, `ai_document_embeddings`, `ai_user_preferences` | Persistent AI Tutor chat threads, quizzes, usage quotas, and preferences |
| `006_push_and_chat_threads.sql` | `push_subscriptions`, `in_app_notifications` | Web Push VAPID subscriptions and in-app notification inbox |
| `007_academic_monitoring.sql` | `academic_attendance`, `academic_marks`, `academic_audit_logs`, `academic_reports` | Student attendance, exam marks, audit trail, and AI reports |
| `008_register_number_excel_imports.sql` | `academic_import_history`, `academic_attendance_summaries` | Excel import audit log and Register Number attendance summaries |
| `009_daily_attendance_system.sql` | Daily attendance schema & 9:00 AM IST publishing | Unique `(student_id, date)` daily attendance & IST publish rules |

---

## 4. Navigation, Roles & Responsive Design
- **Student Role:** Accesses `#welcome`, `#auth`, `#student/home`, `#student/vault`, `#student/assignments`, `#student/analytics`, `#student/ai`, and `#student/profile`. Strictly blocked from `#admin/*` routes at both router and API layers.
- **Staff / Faculty Role:** Authenticates via `/api/auth/staff/login` to access `#staff/dashboard` (academic analytics for assigned classes) and `#teacher/ai`.
- **Administrator Role:** Authenticates separately at `#admin/login` (`Naveen Kumar`) to access `#admin/dashboard`, `#admin/analytics`, `#admin/students`, `#admin/teachers`, `#admin/resources`, `#admin/timetable`, `#admin/settings`, and `#admin/ai`.
- **Responsive Mobile Experience:** Tailwind responsive breakpoints (`sm:`, `md:`, `lg:`) adapt sidebars into collapsible mobile navigation drawers and stack multi-column KPI grids cleanly on `390×844` smartphone viewports.
