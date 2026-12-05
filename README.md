# Radar

**LinkedIn Feed Intelligence, Verified Email Discovery & AI Outreach Side Panel**

> **[Download & Install Page (GitHub Pages)](https://uditgaur3.github.io/radar/)** · **[Direct Download v1.1.0 (.zip)](https://github.com/uditgaur3/radar/releases/latest/download/radar-v1.1.0.zip)**

Radar is a Manifest V3 Chrome Extension that tracks the LinkedIn post currently in your viewport, filters out promoted ads and feed noise, extracts accurate author/reposter/company signals, auto-scans company career pages, discovers verified public emails, and drafts tailored outreach using Google Gemini or the built-in Smart Radar fallback.

---

## Core Capabilities

### 1. Real-Time Viewport Post Radar
- **Single-Post Focus**: Uses viewport center-proximity geometry (`scroll`, `resize`, click-to-focus, and `MutationObserver`) to latch onto one organic LinkedIn post at a time with a subtle focus ring and a compact `26×26` bottom-right quick-action badge.
- **Tab-Scoped Isolation**: Isolates Side Panel state per browser tab (`activePostsByTab` in `chrome.storage.session`), so multiple LinkedIn tabs never overwrite each other.
- **Promoted Ad & Feed Noise Filtering**: Automatically detects and skips Promoted/Sponsored cards (including modern 2026 follower-count + Promoted headers) and feed blocks like *People you may know*, *Add to your feed*, *Recommended for you*, and *LinkedIn News*.

### 2. Author, Reposter, Company & Post-Age Intelligence
- **Engagement & Repost Attribution**: Separates engagers (`X likes this`, `X commented on this`) and reposters (both direct reposts and quote reposts with commentary) from the original post author — including Company/Brand Page posts without `/in/` links.
- **Exact Post Age & Apply Links**: Extracts original post timestamps from LinkedIn activity IDs and modern obfuscated 2026 actor headers (e.g., `16h`, `24m`, `2d`), along with external apply/career URLs in the post.
- **Responsive Multi-Breakpoint Bento UI**:
  - **Compact HUD (`< 560px`)**: Clean 2-tile Bento strip (**Fit Score** meter + **Post Age**), Author Hero, Post Intelligence, Outreach Studio, and Utility Cards.
  - **Split Workspace (`>= 560px`)**: 2-column layout with Author + Intelligence on the left and Outreach Studio + Email + Career Radar on the right.

### 3. Gemini AI, Rotating Key Pool & API Quota Hub
- **Dedicated API & Quota Hub**: Clicking the header `API` pill opens a live telemetry hub showing active keys, healthy vs. rate-limited cooldowns, live RPM/RPD usage, and a quick model switcher — separate from the full Settings drawer.
- **Multi-Key Auto-Rotation**: Cycles across multiple Gemini API keys and automatically rotates on `429` / rate-limit responses, with automatic fallback if a saved model is unavailable.
- **Match My Writing Style & Base Resumes**: Enforces custom tone constraints (e.g., lowercase, no dashes, no formal sign-offs) and weaves in relevant skills from up to 4 uploaded PDF/DOCX/TXT resumes.
- **Smart Radar Fallback**: Generates structured summaries, intent classification, key takeaways, and outreach drafts locally even without an API key configured.

### 4. Auto Company Career Scanner & Verified Email Discovery
- **Automatic Career & Role Scanning**: Automatically probes public company career paths (`/careers`, `/jobs`, `/join-us`, `careers.<domain>`, `jobs.<domain>`) and ATS links (Greenhouse, Lever, Ashby, Workable, Wellfound, etc.), caching results locally.
- **Multi-Post Company Grouping**: Tracks when a company appears multiple times in your feed (`Seen N× in feed`) and links related posts together.
- **Zero-Guess Email Discovery**: Extracts explicit emails from post text (with common typo cleanup), checks DNS MX records via `dns.google`, and scans public company `/contact` / `/about` pages — never inventing unverified email guesses.

### 5. Structured Leads CRM & Hourly Unapplied-Jobs Digest
- **Leads CRM**: Auto-saves analyzed organic posts with **Original Post Date**, **Live Elapsed Time** (`m ago` under 1 hour, `h m ago` under 24 hours, `d h ago` beyond), Fit Score, Intent, Verified Email chips, company appearance counts (`N× in feed`), and status tracking (`New`, `Applied`, `Connected`, `Replied`, `Interview`, `Skipped`).
- **Hourly Dual-Model Reminder Digest *(Under Development)***:
  - Runs every 60 minutes via `chrome.alarms` (or manually via **Run Digest**) across all unapplied job leads.
  - **Stage 1 (Smart Batch Model)**: Combines all unapplied jobs into a single request to minimize RPM usage while drafting tailored LinkedIn Notes/DMs for each original poster alongside their Email and Apply Link.
  - **Stage 2 (Fast Cross-Check Model)**: Reviews Stage 1 output against the source lead records to verify no names, emails, or apply links were mixed up.
  - Delivers via optional **Webhook / Apps Script URL** (for automatic background email delivery), Chrome desktop notification, and 1-click **Email Digest** (Gmail compose).
- **Portable JSON & CSV Persistence**: Export or import the full local database (`savedLeads`, `companyJobsCache`, `digestHistory`, `latestDigest`) as JSON, or export filtered leads to CSV.

---

## Local Setup & Configuration

1. Open **Google Chrome** and go to `chrome://extensions/`.
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select this repository folder.
4. Open [LinkedIn Feed](https://www.linkedin.com/feed/) and click the **Radar** toolbar icon (or the floating badge on any focused post) to open the Side Panel.
5. Open **Settings** (gear icon):
   - Add one or more Gemini API keys and click **Check Keys & Quota**.
   - Fill in **About You** (or click **Sync LinkedIn** while viewing your `/in/...` profile tab) and optionally upload base resumes.
   - Configure **Hourly Digest & JSON Database** with your reminder email (and optional webhook URL for automated background sending).

---

## Verification

Run the automated unit, DOM, and regression test suites:

```bash
npm test
```

This runs `test_extension_core.js`, `test_modern_linkedin_dom.js`, and `test_screenshot_fixes.js`.
