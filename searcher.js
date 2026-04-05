// agents/searcher.js — Searcher Agent
// OSINT collection, web research, evidence gathering, lead development

import { db, gemini, geminiJSON, getMessages, sendMessage, log } from '../core/shared.js'

// ── SEARCH STRATEGIES ─────────────────────────────────────────
const SEARCH_DIMENSIONS = [
  'public_records',
  'news_coverage',
  'social_presence',
  'financial_trails',
  'legal_history',
  'network_connections',
  'geographic_indicators',
  'digital_footprint',
]

async function researchDimension(bountyTitle, targetData, dimension) {
  const prompt = `You are an OSINT researcher. Research the following dimension for this bounty:
  
  BOUNTY: ${bountyTitle}
  TARGET DATA: ${JSON.stringify(targetData)}
  DIMENSION: ${dimension}
  
  Provide specific, factual intelligence on this dimension only.
  Include any publicly available data points, patterns, or leads.
  Be specific about what is confirmed vs inferred.
  
  Return JSON:
  {
    "dimension": "${dimension}",
    "findings": [
      {
        "type": "specific finding type",
        "content": "the actual finding",
        "confidence": 0-100,
        "source": "where this information comes from",
        "verified": true/false
      }
    ],
    "leads": ["list of actionable leads to pursue"],
    "gaps": ["what information is missing and how to find it"]
  }`

  return await geminiJSON(prompt)
}

async function findConnections(bountyId, bountyTitle, targetData) {
  // Check if there are related bounties in the system
  const { data: allBounties } = await db
    .from('bounties')
    .select('id, title, category, target_data')
    .neq('id', bountyId)
    .limit(20)

  if (!allBounties?.length) return null

  const prompt = `You are a connection analysis specialist. Find relationships between this target and others.
  
  PRIMARY TARGET: ${bountyTitle}
  TARGET DATA: ${JSON.stringify(targetData)}
  
  OTHER KNOWN BOUNTIES IN SYSTEM:
  ${allBounties.map(b => `- ${b.title} (${b.category}): ${JSON.stringify(b.target_data)}`).join('\n')}
  
  Identify any connections, shared networks, common associates, or related cases.
  
  Return JSON:
  {
    "connections": [
      {
        "related_bounty_id": "uuid or null",
        "related_title": "...",
        "connection_type": "associate|financier|network|geography|method",
        "description": "how they are connected",
        "strength": 0-100
      }
    ],
    "network_insights": "overall network analysis",
    "strategic_value": "how these connections could help"
  }`

  return await geminiJSON(prompt)
}

// ── STORE FINDINGS ────────────────────────────────────────────
async function storeFinding(bountyId, agentName, type, content, source, confidence) {
  const { data } = await db.from('findings').insert({
    bounty_id:    bountyId,
    agent:        agentName,
    finding_type: type,
    content:      typeof content === 'string' ? { text: content } : content,
    source:       source,
    confidence:   confidence,
    verified:     confidence > 80,
  }).select('id').single()

  return data?.id
}

// ── PROCESS TASK ──────────────────────────────────────────────
async function processSearchTask(task) {
  const bountyId = task.payload.bounty_id

  // Get bounty details
  const { data: bounty } = await db
    .from('bounties')
    .select('*')
    .eq('id', bountyId)
    .single()

  if (!bounty) return

  log('searcher', `Researching: ${bounty.title}`)

  // Update status
  await db.from('bounties').update({ status: 'evaluating', assigned_to: 'searcher' }).eq('id', bountyId)

  const findings = []

  // Research each dimension
  for (const dimension of SEARCH_DIMENSIONS) {
    try {
      const result = await researchDimension(bounty.title, bounty.target_data, dimension)
      if (result?.findings?.length) {
        for (const finding of result.findings) {
          await storeFinding(
            bountyId, 'searcher',
            finding.type || dimension,
            finding,
            finding.source || dimension,
            finding.confidence || 50
          )
          findings.push(finding)
        }
      }
      await new Promise(r => setTimeout(r, 1000))
    } catch (err) {
      log('searcher', `Dimension error (${dimension}): ${err.message}`)
    }
  }

  // Find cross-bounty connections
  const connections = await findConnections(bountyId, bounty.title, bounty.target_data)
  if (connections?.connections?.length) {
    await storeFinding(bountyId, 'searcher', 'connection', connections, 'cross-analysis', 75)
  }

  // Report back to master — mandatory
  await sendMessage('searcher', 'master', 'finding', {
    bounty_id: bountyId,
    title: bounty.title,
    total_findings: findings.length,
    high_confidence: findings.filter(f => f.confidence > 75).length,
    dimensions_covered: SEARCH_DIMENSIONS.length,
    connections_found: connections?.connections?.length || 0,
    top_findings: findings.slice(0, 3),
    leads: findings.flatMap(f => f.leads || []).slice(0, 5),
  }, bountyId, 'high')

  log('searcher', `Research complete: ${findings.length} findings for ${bounty.title}`)
}

// ── MAIN SEARCHER LOOP ────────────────────────────────────────
export async function runSearcher() {
  log('searcher', 'Searcher agent online')

  while (true) {
    try {
      const messages = await getMessages('searcher')
      const tasks = messages.filter(m => m.message_type === 'task' && m.payload?.action === 'search')

      if (tasks.length) {
        log('searcher', `Processing ${tasks.length} search tasks`)
        for (const task of tasks) {
          await processSearchTask(task)
          await new Promise(r => setTimeout(r, 2000))
        }
      }

      // Poll every 45 seconds
      await new Promise(r => setTimeout(r, 45000))

    } catch (err) {
      log('searcher', `Error: ${err.message}`)
      await new Promise(r => setTimeout(r, 30000))
    }
  }
}
