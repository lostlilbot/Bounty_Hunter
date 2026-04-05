// agents/thinker.js — Thinker Agent
// Pattern recognition, strategic synthesis, cross-bounty intelligence, approach generation

import { db, geminiJSON, getMessages, sendMessage, sendAlert, log } from '../core/shared.js'

async function deepPatternAnalysis(bounty, allFindings, evaluation) {
  const prompt = `You are a strategic intelligence analyst. Synthesise all available data and generate 
  actionable strategic insights for this bounty.
  
  BOUNTY: ${bounty.title}
  CATEGORY: ${bounty.category}
  REWARD: ${bounty.reward_currency} ${bounty.reward_max?.toLocaleString() || '?'}
  PRIORITY SCORE: ${bounty.priority_score}
  URGENCY: ${bounty.urgency}
  
  ALL FINDINGS (${allFindings.length}):
  ${allFindings.map(f => `[${f.finding_type}|conf:${f.confidence}] ${JSON.stringify(f.content)}`).join('\n')}
  
  EVALUATION SUMMARY:
  ${JSON.stringify(evaluation)}
  
  Provide deep strategic analysis:
  
  1. PATTERN ANALYSIS: What patterns emerge across all findings?
  2. OPTIMAL APPROACH: The single best approach strategy given all data
  3. HIDDEN CONNECTIONS: What non-obvious connections or leverage points exist?
  4. RISK MITIGATION: How to minimise the main risks identified?
  5. RESOURCE OPTIMISATION: How to achieve maximum result with minimum resources?
  6. TIMING STRATEGY: When and how to act for best outcome?
  7. INTELLIGENCE GAPS: What critical information is still missing?
  8. CREATIVE ANGLES: Non-standard approaches others would miss?
  
  Return JSON:
  {
    "pattern_summary": "key patterns identified",
    "optimal_approach": {
      "strategy": "the recommended strategy",
      "steps": ["step 1", "step 2", "step 3"],
      "timeline": "realistic timeline",
      "success_probability_adjusted": 0-100
    },
    "hidden_leverage": ["non-obvious leverage point 1", "leverage point 2"],
    "risk_mitigation": {"risk": "mitigation approach"},
    "intelligence_gaps": [
      {
        "gap": "what is unknown",
        "impact": "high|medium|low",
        "how_to_fill": "approach to find this"
      }
    ],
    "creative_angles": ["angle 1", "angle 2"],
    "confidence_level": 0-100,
    "final_recommendation": "definitive go/no-go with rationale"
  }`

  return await geminiJSON(prompt)
}

async function crossPortfolioAnalysis() {
  // Get all active bounties and their findings
  const { data: activeBounties } = await db
    .from('bounties')
    .select('id, title, category, target_data, priority_score, urgency')
    .in('status', ['active', 'discovered'])
    .not('priority_score', 'is', null)
    .order('priority_score', { ascending: false })
    .limit(15)

  if (!activeBounties?.length) return null

  const prompt = `You are a portfolio intelligence analyst. Analyse the complete bounty portfolio 
  and identify strategic cross-cutting insights.
  
  ACTIVE PORTFOLIO (${activeBounties.length} bounties):
  ${activeBounties.map(b =>
    `[Score:${b.priority_score}|${b.urgency}] ${b.title} (${b.category})`
  ).join('\n')}
  
  Provide portfolio-level strategic analysis:
  
  Return JSON:
  {
    "portfolio_health": "overall assessment",
    "concentration_risks": ["any risky concentrations"],
    "synergies": [
      {
        "bounties": ["title1", "title2"],
        "synergy": "how these could be worked together",
        "combined_value": "estimated combined value"
      }
    ],
    "resource_allocation": "how to allocate effort across portfolio",
    "highest_leverage": "single highest leverage action across the entire portfolio",
    "emerging_patterns": "any patterns visible only at portfolio level",
    "recommended_sequence": ["work in this order for maximum efficiency"]
  }`

  return await geminiJSON(prompt)
}

async function processThinkerTask(task) {
  const bountyId = task.payload.bounty_id
  const isUrgent = task.payload.urgency === 'critical' || task.priority === 'urgent'

  const { data: bounty } = await db
    .from('bounties')
    .select('*')
    .eq('id', bountyId)
    .single()

  if (!bounty) return

  log('thinker', `${isUrgent ? '🚨 URGENT ' : ''}Analyzing: ${bounty.title}`)

  // Get all findings
  const { data: findings } = await db
    .from('findings')
    .select('*')
    .eq('bounty_id', bountyId)

  // Get evaluation finding
  const evaluation = findings?.find(f => f.finding_type === 'evaluation')?.content || {}

  // Deep analysis
  const analysis = await deepPatternAnalysis(bounty, findings || [], evaluation)
  if (!analysis) return

  // Store analysis
  await db.from('analyses').insert({
    bounty_id:            bountyId,
    analysis_type:        'comprehensive',
    summary:              analysis.final_recommendation,
    detail:               analysis,
    confidence:           analysis.confidence_level,
    action_recommended:   analysis.optimal_approach?.strategy,
  })

  // MANDATORY report to master
  await sendMessage('thinker', 'master', 'analysis', {
    bounty_id:              bountyId,
    title:                  bounty.title,
    final_recommendation:   analysis.final_recommendation,
    optimal_approach:       analysis.optimal_approach,
    hidden_leverage:        analysis.hidden_leverage,
    intelligence_gaps:      analysis.intelligence_gaps,
    creative_angles:        analysis.creative_angles,
    confidence:             analysis.confidence_level,
    adjusted_probability:   analysis.optimal_approach?.success_probability_adjusted,
  }, bountyId, isUrgent ? 'urgent' : 'high')

  // Alert on high-confidence high-value findings
  if (analysis.confidence_level >= 75 && bounty.priority_score >= 500) {
    await sendAlert(
      `Strategic Analysis: ${bounty.title}`,
      `THINKER AGENT — HIGH CONFIDENCE ANALYSIS\n${'─'.repeat(50)}\n\n` +
      `BOUNTY: ${bounty.title}\n` +
      `REWARD: ${bounty.reward_currency} ${bounty.reward_max?.toLocaleString()}\n` +
      `PRIORITY SCORE: ${bounty.priority_score}\n` +
      `CONFIDENCE: ${analysis.confidence_level}%\n\n` +
      `RECOMMENDATION:\n${analysis.final_recommendation}\n\n` +
      `OPTIMAL APPROACH:\n${analysis.optimal_approach?.strategy}\n\n` +
      `STEPS:\n${analysis.optimal_approach?.steps?.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n` +
      `HIDDEN LEVERAGE:\n${analysis.hidden_leverage?.join('\n')}\n\n` +
      `CREATIVE ANGLES:\n${analysis.creative_angles?.join('\n')}`,
      isUrgent ? 'urgent' : 'high'
    )
  }

  log('thinker', `Analysis complete: ${bounty.title} | Confidence: ${analysis.confidence_level}%`)
}

// ── MAIN THINKER LOOP ─────────────────────────────────────────
export async function runThinker() {
  log('thinker', 'Thinker agent online')
  let cycleCount = 0

  while (true) {
    try {
      cycleCount++

      const messages = await getMessages('thinker')
      const tasks = messages.filter(m =>
        m.message_type === 'task' || m.message_type === 'alert'
      )

      if (tasks.length) {
        log('thinker', `Processing ${tasks.length} analysis tasks`)
        // Urgent tasks first
        const sorted = tasks.sort((a, b) =>
          a.priority === 'urgent' ? -1 : b.priority === 'urgent' ? 1 : 0
        )
        for (const task of sorted) {
          await processThinkerTask(task)
          await new Promise(r => setTimeout(r, 3000))
        }
      }

      // Every 10 cycles — run cross-portfolio analysis
      if (cycleCount % 10 === 0) {
        log('thinker', 'Running cross-portfolio analysis...')
        const portfolioAnalysis = await crossPortfolioAnalysis()
        if (portfolioAnalysis) {
          // Store and report to master
          await sendMessage('thinker', 'master', 'analysis', {
            type: 'portfolio_analysis',
            ...portfolioAnalysis
          }, null, 'normal')

          await sendAlert(
            'Portfolio Intelligence Report',
            `CROSS-PORTFOLIO ANALYSIS\n${'─'.repeat(50)}\n\n` +
            `PORTFOLIO HEALTH: ${portfolioAnalysis.portfolio_health}\n\n` +
            `HIGHEST LEVERAGE ACTION:\n${portfolioAnalysis.highest_leverage}\n\n` +
            `SYNERGIES:\n${portfolioAnalysis.synergies?.map(s =>
              `• ${s.bounties?.join(' + ')}: ${s.synergy}`
            ).join('\n')}\n\n` +
            `RECOMMENDED SEQUENCE:\n${portfolioAnalysis.recommended_sequence?.map((s, i) =>
              `${i + 1}. ${s}`
            ).join('\n')}`,
            'normal'
          )
        }
      }

      await new Promise(r => setTimeout(r, 90000))

    } catch (err) {
      log('thinker', `Error: ${err.message}`)
      await new Promise(r => setTimeout(r, 30000))
    }
  }
}
