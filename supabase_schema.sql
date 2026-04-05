-- Bounty Hunter — Supabase Schema
-- Run in Supabase SQL editor

-- ── BOUNTIES ────────────────────────────────────────────────
-- All discovered bounty opportunities
CREATE TABLE bounties (
  id              UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),

  -- Identity
  title           TEXT NOT NULL,
  category        TEXT NOT NULL, -- 'wanted_person' | 'bug_bounty' | 'crypto' | 'government' | 'commercial' | 'creative'
  source          TEXT NOT NULL, -- where found / how generated
  source_url      TEXT,
  external_id     TEXT,          -- ID from source system if any

  -- Target details (stored as JSONB for flexibility)
  target_data     JSONB NOT NULL DEFAULT '{}',
  -- Examples:
  -- Person: {"name": "...", "aliases": [], "last_known": "...", "charges": []}
  -- Bug: {"program": "...", "scope": "...", "type": "..."}
  -- Crypto: {"address": "...", "amount": "...", "chain": "..."}

  -- Reward
  reward_min      NUMERIC,
  reward_max      NUMERIC,
  reward_currency TEXT DEFAULT 'USD',
  reward_notes    TEXT,

  -- Evaluation scores (set by Evaluator agent)
  probability_score    INTEGER,  -- 0-100: likelihood of success
  effort_score         INTEGER,  -- 0-100: effort required (higher = more effort)
  priority_score       NUMERIC,  -- calculated: (reward_max * probability) / effort
  urgency              TEXT,     -- 'critical' | 'high' | 'medium' | 'low'

  -- Status
  status          TEXT DEFAULT 'discovered', -- 'discovered' | 'evaluating' | 'active' | 'closed' | 'expired'
  assigned_to     TEXT,          -- which worker is active on this
  master_notes    TEXT,          -- master agent strategic notes

  -- Flags
  is_verified     BOOLEAN DEFAULT FALSE,
  alert_sent      BOOLEAN DEFAULT FALSE,
  expires_at      TIMESTAMPTZ
);

-- ── AGENT MESSAGES ───────────────────────────────────────────
-- Internal message bus — all agents read/write here
CREATE TABLE agent_messages (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at  TIMESTAMPTZ DEFAULT NOW(),

  from_agent  TEXT NOT NULL,  -- 'master' | 'searcher' | 'evaluator' | 'thinker'
  to_agent    TEXT NOT NULL,  -- 'master' | 'searcher' | 'evaluator' | 'thinker' | 'all'
  bounty_id   UUID REFERENCES bounties(id),

  message_type TEXT NOT NULL, -- 'task' | 'finding' | 'analysis' | 'alert' | 'status'
  payload      JSONB NOT NULL DEFAULT '{}',
  priority     TEXT DEFAULT 'normal', -- 'urgent' | 'high' | 'normal' | 'low'
  read_at      TIMESTAMPTZ
);

-- ── FINDINGS ────────────────────────────────────────────────
-- Raw intelligence gathered by Searcher
CREATE TABLE findings (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  bounty_id   UUID REFERENCES bounties(id),

  agent       TEXT NOT NULL,
  finding_type TEXT NOT NULL, -- 'location' | 'contact' | 'asset' | 'pattern' | 'connection' | 'lead'
  content     JSONB NOT NULL,
  source      TEXT,
  confidence  INTEGER,        -- 0-100
  verified    BOOLEAN DEFAULT FALSE,
  notes       TEXT
);

-- ── THINKER ANALYSES ─────────────────────────────────────────
-- Strategic analysis from Thinker agent
CREATE TABLE analyses (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  bounty_id   UUID REFERENCES bounties(id),

  analysis_type TEXT NOT NULL, -- 'pattern' | 'connection' | 'approach' | 'risk'
  summary     TEXT NOT NULL,
  detail      JSONB NOT NULL DEFAULT '{}',
  confidence  INTEGER,
  action_recommended TEXT
);

-- ── MASTER LOG ───────────────────────────────────────────────
-- Master agent decision and activity log
CREATE TABLE master_log (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at  TIMESTAMPTZ DEFAULT NOW(),

  event_type  TEXT NOT NULL,
  bounty_id   UUID REFERENCES bounties(id),
  detail      JSONB NOT NULL DEFAULT '{}',
  outcome     TEXT
);

-- ── INDEXES ──────────────────────────────────────────────────
CREATE INDEX idx_bounties_status ON bounties(status);
CREATE INDEX idx_bounties_priority ON bounties(priority_score DESC NULLS LAST);
CREATE INDEX idx_bounties_category ON bounties(category);
CREATE INDEX idx_messages_to_agent ON agent_messages(to_agent, read_at);
CREATE INDEX idx_messages_bounty ON agent_messages(bounty_id);
CREATE INDEX idx_findings_bounty ON findings(bounty_id);

-- ── RLS ──────────────────────────────────────────────────────
ALTER TABLE bounties ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE master_log ENABLE ROW LEVEL SECURITY;

-- Service role has full access (agents use service key)
CREATE POLICY "Service full access" ON bounties FOR ALL USING (true);
CREATE POLICY "Service full access" ON agent_messages FOR ALL USING (true);
CREATE POLICY "Service full access" ON findings FOR ALL USING (true);
CREATE POLICY "Service full access" ON analyses FOR ALL USING (true);
CREATE POLICY "Service full access" ON master_log FOR ALL USING (true);
