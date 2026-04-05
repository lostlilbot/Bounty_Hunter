// src/main.js — Bounty Hunter System Entry Point
// Runs Master + 3 Workers as concurrent async processes

import 'dotenv/config'
import { runMaster }    from '../agents/master.js'
import { runSearcher }  from '../agents/searcher.js'
import { runEvaluator } from '../agents/evaluator.js'
import { runThinker }   from '../agents/thinker.js'
import { db, sendAlert, log } from '../core/shared.js'

// ── STARTUP VALIDATION ────────────────────────────────────────
function validateEnv() {
  const required = [
    'SUPABASE_URL', 'SUPABASE_SERVICE_KEY',
    'GEMINI_API_KEY',
    'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'ALERT_EMAIL'
  ]
  const missing = required.filter(k => !process.env[k])
  if (missing.length) {
    console.error(`❌ Missing environment variables: ${missing.join(', ')}`)
    process.exit(1)
  }
}

async function testConnections() {
  console.log('Testing connections...')

  // Test Supabase
  const { error } = await db.from('bounties').select('id').limit(1)
  if (error) {
    console.error('❌ Supabase connection failed:', error.message)
    console.error('Run supabase_schema.sql in your Supabase SQL editor first.')
    process.exit(1)
  }
  console.log('✅ Supabase connected')

  // Test Gemini
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply: ONLINE' }] }] })
    }
  )
  if (!res.ok) {
    console.error('❌ Gemini API failed:', res.status)
    process.exit(1)
  }
  console.log('✅ Gemini API connected')
}

// ── MAIN ──────────────────────────────────────────────────────
async function main() {
  console.log('\n' + '═'.repeat(60))
  console.log('  BOUNTY HUNTER SYSTEM — STARTING')
  console.log('  Master + Searcher + Evaluator + Thinker')
  console.log('═'.repeat(60) + '\n')

  validateEnv()
  await testConnections()

  // Startup alert
  await sendAlert(
    'System Online',
    `BOUNTY HUNTER SYSTEM STARTED\n` +
    `Time: ${new Date().toISOString()}\n` +
    `Agents: Master, Searcher, Evaluator, Thinker\n` +
    `Scan interval: ${process.env.MASTER_SCAN_INTERVAL || 30} minutes\n` +
    `Min reward threshold: $${process.env.MIN_REWARD_THRESHOLD || 1000}`,
    'normal'
  )

  // Run all 4 agents concurrently
  // Each runs its own infinite loop — they don't block each other
  console.log('\n🚀 Launching all agents...\n')

  await Promise.all([
    runMaster().catch(err => {
      console.error('MASTER CRASHED:', err)
      process.exit(1)
    }),
    runSearcher().catch(err => {
      console.error('SEARCHER CRASHED:', err)
      process.exit(1)
    }),
    runEvaluator().catch(err => {
      console.error('EVALUATOR CRASHED:', err)
      process.exit(1)
    }),
    runThinker().catch(err => {
      console.error('THINKER CRASHED:', err)
      process.exit(1)
    }),
  ])
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('\n[SHUTDOWN] SIGTERM received')
  await sendAlert('System Shutdown', 'Bounty Hunter system shutting down gracefully.', 'normal')
  process.exit(0)
})

process.on('uncaughtException', async (err) => {
  console.error('[FATAL]', err)
  await sendAlert('System Error', `UNCAUGHT EXCEPTION:\n${err.message}\n${err.stack}`, 'urgent')
  process.exit(1)
})

main()
