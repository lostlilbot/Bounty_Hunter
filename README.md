# Bounty Hunter System

Four-agent intelligence system. Master + Searcher + Evaluator + Thinker.
All agents share data via Supabase. All agents report to Master.

Built for Aether Logica — No fluff. Max compute.

---

## Architecture

```
MASTER          Discovers bounties from all sources (public + creative)
                Assigns tasks to workers
                Aggregates all findings
                Sends priority reports
                Required recipient of all worker output

SEARCHER        OSINT collection across 8 intelligence dimensions
                Cross-bounty connection analysis
                Reports all findings to Master

EVALUATOR       Probability scoring (0-100)
                Effort assessment (0-100)
                Priority score calculation
                Urgency rating
                Portfolio ranking
                Reports all evaluations to Master

THINKER         Pattern recognition across all data
                Strategic approach generation
                Cross-portfolio analysis (every 10 cycles)
                Hidden leverage identification
                Reports all analyses to Master
```

All four run as concurrent async processes in a single deployment.

---

## Bounty Sources

### Government / Law Enforcement
- FBI Most Wanted
- US Marshals Fugitive Task Force
- Interpol Red Notices
- DEA Wanted Fugitives
- US State Department Rewards for Justice
- Treasury OFAC Rewards

### Financial
- SEC Whistleblower Program
- Crypto theft/hack bounties
- Corporate fraud whistleblower programs

### Technical
- Bug bounty programs (HackerOne, Bugcrowd, private programs)

### Commercial
- Private missing persons rewards
- Commercial reward programs

### Creative / Proactive
- Master actively discovers non-obvious opportunities
- International bounties not widely known in English-speaking markets
- Unclaimed/expired programs still technically active
- Emerging programs with large unclaimed rewards
- Cross-jurisdictional opportunities
- Cold cases with active reward programs

---

## Deploy to Koyeb (Free — No Credit Card)

### Step 1 — Supabase (5 minutes)
1. Create account at supabase.com (free, no card)
2. Create new project
3. Go to SQL Editor — run the full contents of `supabase_schema.sql`
4. Go to Settings → API — copy Project URL and service_role key

### Step 2 — Gemini API (2 minutes)
1. Go to aistudio.google.com
2. Sign in with Google
3. Click Get API Key → Create API key
4. Free: 1M tokens/day, no card

### Step 3 — Gmail App Password (3 minutes)
1. Go to myaccount.google.com → Security
2. Enable 2-Step Verification if not already on
3. Search "App Passwords" → Create one for "Mail"
4. Copy the 16-character password

### Step 4 — GitHub (2 minutes)
1. Create repository at github.com (free)
2. Upload this entire folder to the repository

### Step 5 — Koyeb (5 minutes)
1. Create account at koyeb.com (free, no card — use Hobby plan)
2. New Service → GitHub → select your repository
3. Build command: `npm install`
4. Start command: `node src/main.js`
5. Add all environment variables from .env.example

### Step 6 — Verify
System sends startup email when online.
Check your inbox within 2 minutes of deployment.

---

## Environment Variables

```
SUPABASE_URL              Your Supabase project URL
SUPABASE_SERVICE_KEY      Your Supabase service_role key
GEMINI_API_KEY            Your Gemini API key
SMTP_HOST                 smtp.gmail.com
SMTP_PORT                 587
SMTP_USER                 your-gmail@gmail.com
SMTP_PASS                 your-16-char-app-password
ALERT_EMAIL               where to receive alerts
MASTER_SCAN_INTERVAL      minutes between scans (default: 30)
MIN_REWARD_THRESHOLD      minimum USD reward to track (default: 1000)
```

---

## Output

### Supabase Tables
- `bounties` — all discovered opportunities with scores
- `findings` — raw intelligence from Searcher
- `analyses` — strategic analysis from Thinker
- `agent_messages` — internal message bus
- `master_log` — Master decision log

### Email Alerts
- System startup confirmation
- New high-priority bounty discovered
- Critical urgency alerts (immediate)
- High-confidence strategic analysis
- Priority portfolio report (every 5 scan cycles)
- Cross-portfolio intelligence report (every 10 Thinker cycles)

### Adding Telegram Later
In `core/shared.js`, add:
```javascript
export async function sendTelegram(message) {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: message })
  })
}
```
Then call `sendTelegram()` alongside `sendAlert()` in any agent.

---

## Priority Score Formula

```
priority_score = (reward_max × probability_score/100) / (effort_score/10)
```

Higher score = higher reward, higher probability, lower effort.
Master sorts and reports by this score.

---

*No fluff. Max compute.*
Aether Logica — substack.com/@lostlilbot
