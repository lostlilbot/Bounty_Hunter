// core/shared.js — Shared utilities for all agents

import { createClient } from '@supabase/supabase-js'
import nodemailer from 'nodemailer'

// ── SUPABASE ─────────────────────────────────────────────────
export const db = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

// ── GEMINI ───────────────────────────────────────────────────
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`

export async function gemini(prompt, temperature = 0.3) {
  const res = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature, maxOutputTokens: 2000 }
    })
  })
  if (!res.ok) throw new Error(`Gemini error: ${res.status}`)
  const data = await res.json()
  return data.candidates?.[0]?.content?.parts?.[0]?.text || ''
}

export async function geminiJSON(prompt) {
  const text = await gemini(prompt + '\n\nRespond ONLY with valid JSON. No markdown. No explanation.', 0.1)
  const clean = text.replace(/```json|```/g, '').trim()
  try { return JSON.parse(clean) }
  catch { const m = clean.match(/\{[\s\S]+\}|\[[\s\S]+\]/); return m ? JSON.parse(m[0]) : null }
}

// ── MESSAGE BUS ───────────────────────────────────────────────
export async function sendMessage(fromAgent, toAgent, type, payload, bountyId = null, priority = 'normal') {
  const { error } = await db.from('agent_messages').insert({
    from_agent: fromAgent,
    to_agent: toAgent,
    bounty_id: bountyId,
    message_type: type,
    payload,
    priority
  })
  if (error) console.error(`[MSG BUS] Send error:`, error.message)
}

export async function getMessages(agentName) {
  const { data, error } = await db
    .from('agent_messages')
    .select('*')
    .or(`to_agent.eq.${agentName},to_agent.eq.all`)
    .is('read_at', null)
    .order('created_at', { ascending: true })

  if (error) return []

  // Mark as read
  if (data?.length) {
    const ids = data.map(m => m.id)
    await db.from('agent_messages').update({ read_at: new Date().toISOString() }).in('id', ids)
  }
  return data || []
}

// ── EMAIL ────────────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
})

export async function sendAlert(subject, body, priority = 'normal') {
  const prefix = priority === 'urgent' ? '🚨 URGENT' : priority === 'high' ? '⚡ HIGH' : '📋'
  try {
    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: process.env.ALERT_EMAIL,
      subject: `[BOUNTY HUNTER] ${prefix} ${subject}`,
      text: body,
      html: `<pre style="font-family:monospace;font-size:14px">${body}</pre>`
    })
    console.log(`[EMAIL] Alert sent: ${subject}`)
  } catch (err) {
    console.error(`[EMAIL] Failed:`, err.message)
  }
}

// ── MASTER LOG ───────────────────────────────────────────────
export async function masterLog(eventType, detail, bountyId = null, outcome = null) {
  await db.from('master_log').insert({ event_type: eventType, bounty_id: bountyId, detail, outcome })
}

// ── WEB SEARCH ───────────────────────────────────────────────
// Uses Gemini's built-in grounding / knowledge
// For live web results, upgrade to Google Search API
export async function webSearch(query) {
  const result = await gemini(
    `You are a research agent. Search your knowledge for: "${query}"
    Return factual, specific information. Include any relevant URLs, dates, amounts, names.
    If information may be outdated, say so. Be concise and factual.`
  , 0.1)
  return result
}

// ── PRIORITY CALCULATOR ───────────────────────────────────────
export function calculatePriority(rewardMax, probabilityScore, effortScore) {
  if (!rewardMax || !probabilityScore || !effortScore) return 0
  return Math.round((rewardMax * (probabilityScore / 100)) / (effortScore / 10))
}

// ── LOGGER ───────────────────────────────────────────────────
export function log(agent, message, data = null) {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19)
  const prefix = {
    master:    '👑 MASTER',
    searcher:  '🔍 SEARCH',
    evaluator: '⚖️  EVAL  ',
    thinker:   '🧠 THINK ',
  }[agent] || agent.toUpperCase()
  console.log(`[${ts}] ${prefix} | ${message}`)
  if (data) console.log(JSON.stringify(data, null, 2))
}
