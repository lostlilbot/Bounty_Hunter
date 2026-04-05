// agents/evaluator.js — Evaluator Agent
// Probability scoring, effort assessment, reward validation, urgency rating

import { db, geminiJSON, getMessages, sendMessage, calculatePriority, log } from '../core/shared.js'

async function evaluateBounty(bounty, findings) {
  const prompt = `You are a professional bounty evaluation specialist with experience in law enforcement, 
  financial investigation, and cybersecurity. Evaluate this bounty opportunity objectively.
  
  BOUNTY: ${bounty.title}
  CATEGORY: ${bounty.category}
  REWARD: ${bounty.reward_currency} ${bounty.reward_min || 0} - ${bounty.reward_max || 0}
  TARGET DATA: ${JSON.stringify(bounty.target_data)}
  KNOWN FINDINGS: ${JSON.stringify(findings?.slice(0, 5))}
  
  Evaluate across all dimensions:
  
  1. PROBABILITY (0-100): Realistic probability of successfully claiming this bounty.
     Consider: information availability, physical/technical accessibility, 
     competition from other hunters, time elapsed, legal complexity.
  
  2. EFFORT (0-100): Total effort required. Higher = more effort.
     Consider: research depth needed, technical skills required, 
     geographic constraints, time investment, resource requirements.
  
  3. REWARD VALIDITY (0-100): How reliable/certain is the reward payment?
     Consider: source credibility, payment history, conditions, legal basis.
  
  4. URGENCY: How time-sensitive is this?
     'critical' = expires soon or competition increasing fast
     'high' = should act within days
     'medium' = weeks available
     'low' = open-ended
  
  5. APPROACH: What is the optimal legal approach path?
  
  6. RISK FACTORS: What are the main risks?
  
  Return JSON:
  {
    "probability_score": 0-100,
    "effort_score": 0-100,
    "reward_validity_score": 0-100,
    "urgency": "critical|high|medium|low",
    "approach_summary": "optimal approach in 2-3 sentences",
    "risk_factors": ["risk 1", "risk 2"],
    "comparable_cases": "any known similar cases and outcomes",
    "recommendation": "pursue|monitor|skip",
    "recommendation_rationale": "why",
    "time_estimate": "realistic time to complete in hours/days",
    "resources_needed": ["resource 1", "resource 2"]
  }`

  return await geminiJSON(prompt)
}

async function compareWithPortfolio(bountyId, priorityScore) {
  // Get top 5 active bounties for comparison
  const { data: portfolio } = await db
    .from('bounties')
    .select('id, title, priority_score, urgency, status')
    .eq('status', 'active')
    .not('priority_score', 'is', null)
    .order('priority_score', { ascending: false })
    .limit(5)

  if (!portfolio?.length) return 'FIRST — no active bounties in portfolio'

  const rank = portfolio.filter(b => b.priority_score > priorityScore).length + 1
  return `RANK ${rank} of ${portfolio.length + 1} in current portfolio`
}

async function processEvalTask(task) {
  const bountyId = task.payload.bounty_id

  const { data: bounty } = await db
    .from('bounties')
    .select('*')
    .eq('id', bountyId)
    .single()

  if (!bounty) return

  log('evaluator', `Evaluating: ${bounty.title}`)

  // Get any findings already gathered by searcher
  const { data: findings } = await db
    .from('findings')
    .select('finding_type, content, confidence')
    .eq('bounty_id', bountyId)
    .limit(10)

  // Run evaluation
  const evaluation = await evaluateBounty(bounty, findings)
  if (!evaluation) return

  // Calculate composite priority score
  const priorityScore = calculatePriority(
    bounty.reward_max,
    evaluation.probability_score,
    evaluation.effort_score
  )

  // Portfolio ranking
  const portfolioRank = await compareWithPortfolio(bountyId, priorityScore)

  // Update bounty with scores
  const newStatus = evaluation.recommendation === 'pursue' ? 'active' :
                    evaluation.recommendation === 'monitor' ? 'discovered' : 'closed'

  await db.from('bounties').update({
    probability_score:  evaluation.probability_score,
    effort_score:       evaluation.effort_score,
    priority_score:     priorityScore,
    urgency:            evaluation.urgency,
    status:             newStatus,
    master_notes:       [
      bounty.master_notes,
      `EVAL: ${evaluation.approach_summary}`,
      `RISKS: ${evaluation.risk_factors?.join(', ')}`,
      `PORTFOLIO: ${portfolioRank}`
    ].filter(Boolean).join('\n\n')
  }).eq('id', bountyId)

  // Store evaluation as finding
  await db.from('findings').insert({
    bounty_id:    bountyId,
    agent:        'evaluator',
    finding_type: 'evaluation',
    content:      { ...evaluation, portfolio_rank: portfolioRank, priority_score: priorityScore },
    source:       'evaluator_agent',
    confidence:   85,
    verified:     true,
  })

  // MANDATORY report to master
  await sendMessage('evaluator', 'master', 'analysis', {
    bounty_id:          bountyId,
    title:              bounty.title,
    probability_score:  evaluation.probability_score,
    effort_score:       evaluation.effort_score,
    priority_score:     priorityScore,
    urgency:            evaluation.urgency,
    recommendation:     evaluation.recommendation,
    portfolio_rank:     portfolioRank,
    approach:           evaluation.approach_summary,
    risks:              evaluation.risk_factors,
    resources_needed:   evaluation.resources_needed,
  }, bountyId, evaluation.urgency === 'critical' ? 'urgent' : 'high')

  // If critical — also alert thinker immediately
  if (evaluation.urgency === 'critical') {
    await sendMessage('evaluator', 'thinker', 'alert', {
      bounty_id: bountyId,
      title: bounty.title,
      urgency: 'critical',
      reason: evaluation.recommendation_rationale,
      instruction: 'PRIORITY ANALYSIS REQUIRED — critical urgency bounty'
    }, bountyId, 'urgent')
  }

  log('evaluator', `Evaluation complete: ${bounty.title} | Score: ${priorityScore} | ${evaluation.recommendation?.toUpperCase()}`)
}

// ── MAIN EVALUATOR LOOP ───────────────────────────────────────
export async function runEvaluator() {
  log('evaluator', 'Evaluator agent online')

  while (true) {
    try {
      const messages = await getMessages('evaluator')
      const tasks = messages.filter(m =>
        m.message_type === 'task' && m.payload?.action === 'evaluate'
      )

      if (tasks.length) {
        log('evaluator', `Processing ${tasks.length} evaluation tasks`)
        for (const task of tasks) {
          await processEvalTask(task)
          await new Promise(r => setTimeout(r, 2000))
        }
      }

      await new Promise(r => setTimeout(r, 60000))

    } catch (err) {
      log('evaluator', `Error: ${err.message}`)
      await new Promise(r => setTimeout(r, 30000))
    }
  }
}
