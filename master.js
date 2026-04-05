// agents/master.js — Master Agent
// Discovers bounties, assigns tasks, aggregates all findings, sends alerts

import { db, geminiJSON, sendMessage, getMessages, sendAlert, masterLog, calculatePriority, log } from '../core/shared.js'

const MIN_REWARD = parseFloat(process.env.MIN_REWARD_THRESHOLD || '1000')

// ── BOUNTY SOURCES ────────────────────────────────────────────
const BOUNTY_SOURCES = [
  // Government / Law enforcement
  { name: 'FBI Most Wanted', type: 'wanted_person', query: 'FBI most wanted list current 2026 reward amounts' },
  { name: 'US Marshals', type: 'wanted_person', query: 'US Marshals fugitive task force wanted persons rewards 2026' },
  { name: 'Interpol Notices', type: 'wanted_person', query: 'Interpol red notices wanted persons current rewards' },
  { name: 'DEA Wanted', type: 'wanted_person', query: 'DEA Drug Enforcement Administration wanted fugitives rewards 2026' },
  { name: 'State Dept Rewards', type: 'government', query: 'US State Department Rewards for Justice program 2026 current bounties' },
  { name: 'OFAC Rewards', type: 'government', query: 'Treasury OFAC rewards for information sanctions evasion 2026' },

  // Crypto / Financial
  { name: 'Crypto Theft Bounties', type: 'crypto', query: 'cryptocurrency hack theft bounty reward 2026 unclaimed' },
  { name: 'Bug Bounty Programs', type: 'bug_bounty', query: 'high value bug bounty programs 2026 HackerOne Bugcrowd maximum rewards' },
  { name: 'Financial Fraud Rewards', type: 'government', query: 'SEC whistleblower reward program 2026 financial fraud bounties' },

  // Commercial
  { name: 'Missing Persons Rewards', type: 'commercial', query: 'private missing persons rewards 2026 large amounts unclaimed' },
  { name: 'Corporate Fraud', type: 'commercial', query: 'corporate whistleblower bounty programs 2026 rewards' },
]

// ── CREATIVE BOUNTY DISCOVERY ─────────────────────────────────
async function discoverCreativeBounties() {
  log('master', 'Running creative bounty discovery...')

  const prompt = `You are a bounty intelligence analyst. Identify non-obvious, high-value bounty opportunities 
  that most hunters would miss. Think creatively across:
  
  - Unclaimed reward programs that have expired or are poorly publicised
  - International bounties not widely known in English-speaking markets
  - Emerging crypto protocol bug bounties with large unclaimed rewards
  - Cold cases with active reward programs
  - Environmental violation rewards (EPA, international equivalents)
  - Tax evasion whistleblower programs internationally
  - Sanctions violation rewards from non-US jurisdictions
  - Ancient/historical bounties still technically active
  
  Return a JSON array of up to 5 creative bounty opportunities:
  [
    {
      "title": "specific opportunity name",
      "category": "wanted_person|bug_bounty|crypto|government|commercial|creative",
      "description": "specific details about this opportunity",
      "estimated_reward_min": 0,
      "estimated_reward_max": 0,
      "reward_currency": "USD",
      "source": "where to find more info",
      "why_overlooked": "why this is non-obvious",
      "probability_estimate": 0
    }
  ]`

  const bounties = await geminiJSON(prompt)
  return bounties || []
}

// ── SCAN KNOWN SOURCES ────────────────────────────────────────
async function scanKnownSources() {
  log('master', `Scanning ${BOUNTY_SOURCES.length} known sources...`)
  const discovered = []

  for (const source of BOUNTY_SOURCES) {
    try {
      const prompt = `Research current bounties from: ${source.name}
      Query: ${source.query}
      
      Return a JSON array of specific, actionable bounties (up to 3 per source):
      [
        {
          "title": "specific bounty name/case",
          "description": "what is being sought",
          "reward_min": 0,
          "reward_max": 0,
          "reward_currency": "USD",
          "reward_notes": "any conditions on the reward",
          "source_url": "official URL if known",
          "target_data": {},
          "expires_at": null,
          "notes": "any relevant context"
        }
      ]`

      const results = await geminiJSON(prompt)
      if (Array.isArray(results)) {
        results.forEach(r => discovered.push({ ...r, source: source.name, category: source.type }))
      }

      // Small delay between sources
      await new Promise(r => setTimeout(r, 1500))
    } catch (err) {
      log('master', `Error scanning ${source.name}: ${err.message}`)
    }
  }

  return discovered
}

// ── STORE BOUNTY ──────────────────────────────────────────────
async function storeBounty(bounty) {
  // Check if already exists (by title similarity)
  const { data: existing } = await db
    .from('bounties')
    .select('id')
    .ilike('title', `%${bounty.title?.slice(0, 30)}%`)
    .limit(1)

  if (existing?.length) return null // Already tracked

  const { data, error } = await db.from('bounties').insert({
    title:          bounty.title,
    category:       bounty.category || 'general',
    source:         bounty.source,
    source_url:     bounty.source_url || null,
    target_data:    bounty.target_data || { description: bounty.description },
    reward_min:     bounty.reward_min || bounty.estimated_reward_min || null,
    reward_max:     bounty.reward_max || bounty.estimated_reward_max || null,
    reward_currency:bounty.reward_currency || 'USD',
    reward_notes:   bounty.reward_notes || bounty.why_overlooked || null,
    expires_at:     bounty.expires_at || null,
    status:         'discovered',
    master_notes:   bounty.notes || null,
  }).select('id, title, reward_max').single()

  if (error) {
    console.error('Store bounty error:', error.message)
    return null
  }

  return data
}

// ── ASSIGN TO WORKERS ─────────────────────────────────────────
async function assignToWorkers(bountyId, bountyTitle, category) {
  // Always notify master of new bounty
  await masterLog('bounty_discovered', { title: bountyTitle, category }, bountyId)

  // Task the searcher first
  await sendMessage('master', 'searcher', 'task', {
    action: 'search',
    bounty_id: bountyId,
    title: bountyTitle,
    instruction: `Gather all available intelligence on this bounty: "${bountyTitle}". 
    Find: current status, target details, any leads, related cases, public records, news coverage.
    Category: ${category}`
  }, bountyId, 'high')

  // Task the evaluator
  await sendMessage('master', 'evaluator', 'task', {
    action: 'evaluate',
    bounty_id: bountyId,
    title: bountyTitle,
    instruction: `Evaluate this bounty opportunity: "${bountyTitle}".
    Assess: probability of success (0-100), effort required (0-100), reward validity, 
    time sensitivity, legal approach path, comparable cases.`
  }, bountyId, 'normal')

  log('master', `Assigned bounty to workers: ${bountyTitle}`)
}

// ── PROCESS INCOMING MESSAGES ─────────────────────────────────
async function processMasterMessages() {
  const messages = await getMessages('master')
  if (!messages.length) return

  log('master', `Processing ${messages.length} incoming messages`)

  for (const msg of messages) {
    if (msg.message_type === 'finding' || msg.message_type === 'analysis') {
      // Worker has new intelligence — check if priority warrants alert
      const { data: bounty } = await db
        .from('bounties')
        .select('title, priority_score, urgency, alert_sent')
        .eq('id', msg.bounty_id)
        .single()

      if (bounty && !bounty.alert_sent && bounty.urgency === 'critical') {
        await sendAlert(
          `Critical Bounty Alert: ${bounty.title}`,
          `FROM: ${msg.from_agent.toUpperCase()}\n` +
          `BOUNTY: ${bounty.title}\n` +
          `PRIORITY SCORE: ${bounty.priority_score}\n\n` +
          `FINDING:\n${JSON.stringify(msg.payload, null, 2)}`,
          'urgent'
        )
        await db.from('bounties').update({ alert_sent: true }).eq('id', msg.bounty_id)
      }
    }

    // Task thinker when both searcher and evaluator have reported
    if (msg.message_type === 'finding' && msg.from_agent === 'searcher') {
      await sendMessage('master', 'thinker', 'task', {
        action: 'analyze',
        bounty_id: msg.bounty_id,
        instruction: `Analyze all available data for bounty ${msg.bounty_id}. 
        Identify patterns, connections, optimal approach strategy, and risk factors.
        Cross-reference with any related bounties in the system.`
      }, msg.bounty_id, 'normal')
    }
  }
}

// ── PRIORITY REPORT ───────────────────────────────────────────
async function sendPriorityReport() {
  const { data: top } = await db
    .from('bounties')
    .select('title, category, reward_max, reward_currency, priority_score, urgency, status')
    .not('priority_score', 'is', null)
    .order('priority_score', { ascending: false })
    .limit(10)

  if (!top?.length) return

  const report = top.map((b, i) =>
    `${i + 1}. [${b.urgency?.toUpperCase() || 'N/A'}] ${b.title}\n` +
    `   Reward: ${b.reward_currency} ${b.reward_max?.toLocaleString() || '?'} | ` +
    `Priority: ${b.priority_score} | Status: ${b.status}`
  ).join('\n\n')

  await sendAlert(
    'Priority Bounty Report',
    `TOP ${top.length} BOUNTIES BY PRIORITY SCORE\n${'─'.repeat(50)}\n\n${report}\n\n` +
    `Generated: ${new Date().toISOString()}`,
    'normal'
  )

  log('master', 'Priority report sent')
}

// ── MAIN MASTER LOOP ──────────────────────────────────────────
export async function runMaster() {
  log('master', 'Master agent online')

  let cycleCount = 0

  while (true) {
    try {
      cycleCount++
      log('master', `Scan cycle #${cycleCount}`)

      // Process incoming worker messages
      await processMasterMessages()

      // Every scan cycle — discover new bounties
      const [sourceBounties, creativeBounties] = await Promise.all([
        scanKnownSources(),
        discoverCreativeBounties()
      ])

      const allBounties = [...sourceBounties, ...creativeBounties]
      log('master', `Discovered ${allBounties.length} potential bounties`)

      let newCount = 0
      for (const bounty of allBounties) {
        if ((bounty.reward_max || bounty.estimated_reward_max || 0) < MIN_REWARD) continue

        const stored = await storeBounty(bounty)
        if (stored) {
          newCount++
          await assignToWorkers(stored.id, stored.title, bounty.category)
          await new Promise(r => setTimeout(r, 500))
        }
      }

      log('master', `${newCount} new bounties stored and assigned`)

      // Send priority report every 5 cycles
      if (cycleCount % 5 === 0) await sendPriorityReport()

      // Wait for next scan interval
      const interval = parseInt(process.env.MASTER_SCAN_INTERVAL || '30') * 60 * 1000
      log('master', `Next scan in ${process.env.MASTER_SCAN_INTERVAL || 30} minutes`)
      await new Promise(r => setTimeout(r, interval))

    } catch (err) {
      log('master', `Cycle error: ${err.message}`)
      await new Promise(r => setTimeout(r, 60000)) // Wait 1 min on error
    }
  }
}
