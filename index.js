import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'dsh-autoloop-agent-gui'
export const inject = ['connection']

class OfficeError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function readConfig() {
  const home = process.env.AGENT_AUTOLOOP_HOME?.trim() || join(homedir(), '.agent-autoloop')
  let config
  try {
    config = JSON.parse(await readFile(join(home, 'config.json'), 'utf8'))
  } catch (error) {
    const message = error.code === 'ENOENT' ? '未找到本机 AutoLoop 配置' : '无法读取本机 AutoLoop 配置'
    throw new OfficeError(503, message)
  }
  if (typeof config?.owner !== 'string' || !config.owner.trim()) {
    throw new OfficeError(503, '本机 AutoLoop 配置缺少 owner 密钥')
  }
  let url
  try {
    url = new URL(config.url || 'http://127.0.0.1:3350')
  } catch {
    throw new OfficeError(503, 'AutoLoop Hub 地址无效')
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new OfficeError(503, '此版本支持同机运行的 AutoLoop Hub')
  }
  return { base: url.href.replace(/\/$/, ''), owner: config.owner }
}

async function hubRequest(config, path, { method = 'GET', authenticated = true, body = {} } = {}) {
  let response
  try {
    response = await fetch(config.base + path, {
      method,
      headers: {
        ...(authenticated && { authorization: 'Bearer ' + config.owner }),
        ...(method === 'POST' && { 'content-type': 'application/json' }),
      },
      ...(method === 'POST' && { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    throw new OfficeError(503, '无法连接本机 AutoLoop Hub')
  }
  if (response.status === 401 || response.status === 403) {
    throw new OfficeError(503, 'AutoLoop Hub 未接受本机凭据')
  }
  if (response.status === 404 && authenticated && path.endsWith('/why')) {
    throw new OfficeError(404, 'Hub 中找不到该轮的执行时间线')
  }
  if (method === 'POST' && [400, 404, 409].includes(response.status)) {
    throw new OfficeError(409, path.endsWith('/answer') ? '卡片或选项已变化，请刷新后重试' : '这轮已结束或状态已变化')
  }
  if (!response.ok) throw new OfficeError(502, 'AutoLoop Hub 返回异常状态')
  try {
    return await response.json()
  } catch {
    throw new OfficeError(502, 'AutoLoop Hub 返回的数据无法读取')
  }
}

const fields = (object, keys) => Object.fromEntries(keys.map((key) => [key, object?.[key]]))
const list = (value) => Array.isArray(value) ? value : []

async function visibleState(config, includeCompleted = false) {
  const data = await hubRequest(config, '/v1/state')
  if (!data?.totals || !['agents', 'runs', 'cards', 'lines'].every((key) => Array.isArray(data[key]))) {
    throw new OfficeError(502, 'AutoLoop Hub 状态格式不兼容')
  }
  const pausedIds = new Set(list(data.pauses).map((pause) => pause.name))
  for (const line of data.lines) if (line.paused) pausedIds.add(line.id)
  const paused = data.lines.filter((line) => pausedIds.has(line.id))
  const lines = data.lines.filter((line) => !pausedIds.has(line.id))
  const activeAgentIds = new Set(lines.map((line) => line.agent))
  const pausedAgentIds = new Set(paused.filter((line) => !activeAgentIds.has(line.agent)).map((line) => line.agent))
  const runs = data.runs.filter((run) => !pausedIds.has(run.rule) && !pausedAgentIds.has(run.agent))
  const active = runs.filter((run) => run.state === 'claimed')
  const doneToday = Math.max(0, (data.totals.doneToday ?? 0)
    - paused.reduce((sum, line) => sum + (line.totals?.doneToday ?? 0), 0))
  const completed = includeCompleted ? await completedToday(config, data, pausedIds, doneToday) : undefined
  return {
    now: data.now,
    completed,
    totals: {
      running: active.length,
      queued: runs.filter((run) => run.state === 'queued').length,
      unknown: runs.filter((run) => run.state === 'unknown').length,
      doneToday,
    },
    agents: data.agents.filter((agent) => !pausedAgentIds.has(agent.id)).map((agent) => ({
      ...fields(agent, ['id', 'name', 'use', 'online', 'seenAt']),
      limited: Boolean(agent.limited),
      totals: { running: active.filter((run) => run.agent === agent.id).length },
    })),
    lines: lines.map((line) => fields(line, ['id', 'name', 'agent', 'every', 'types', 'next'])),
    runs: runs.map((run) => ({
      ...fields(run, ['id', 'rule', 'agent', 'state', 'attempts', 'createdAt', 'claimedAt', 'finishedAt', 'summary', 'error', 'stopping']),
      events: list(run.events).map((event) => fields(event, ['type', 'summary'])),
    })),
    cards: data.cards.filter((card) => !pausedIds.has(card.rule)).map((card) => fields(card, ['id', 'rule', 'kind', 'state', 'title', 'text', 'options', 'createdAt'])),
  }
}

async function completedToday(config, data, pausedIds, expected) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: data.timezone || 'Asia/Shanghai' })
  const today = day.format(new Date(data.now))
  const found = new Map()
  let page = data
  for (let pages = 0; pages < 60; pages++) {
    for (const run of page.runs) {
      if (run.state !== 'done' || pausedIds.has(run.rule)) continue
      const finished = Date.parse(run.finishedAt)
      if (Number.isFinite(finished) && day.format(finished) >= today) {
        found.set(run.id, fields(run, ['id', 'rule', 'agent', 'finishedAt', 'summary']))
      }
    }
    if (found.size >= expected || !page.hasMore || !Number.isSafeInteger(page.nextBefore)) break
    const next = await hubRequest(config, '/v1/state?before=' + page.nextBefore)
    if (!Array.isArray(next?.runs)) throw new OfficeError(502, '无法读取更早的完成记录')
    if (next.hasMore && next.nextBefore >= page.nextBefore) break
    page = next
  }
  const rows = [...found.values()].sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt) || b.id - a.id)
  return { rows, expected }
}

async function state(includeCompleted = false) {
  const config = await readConfig()
  const health = await hubRequest(config, '/healthz', { authenticated: false })
  if (health?.ok !== true) throw new OfficeError(503, 'AutoLoop Hub 未通过健康检查')
  return visibleState(config, includeCompleted)
}

async function stopRuns(request) {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (type !== 'application/json') throw new OfficeError(415, '停止请求必须使用 JSON')
  const input = await request.json().catch(() => null)
  const ids = input?.ids
  if (typeof input?.agent !== 'string' || !input.agent || !Array.isArray(ids) || ids.length < 1
    || ids.length > 50 || new Set(ids).size !== ids.length
    || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw new OfficeError(400, '停止请求中的 Agent 或轮次无效')
  }
  const config = await readConfig()
  const state = await visibleState(config)
  if (!state.agents.some((agent) => agent.id === input.agent)) {
    throw new OfficeError(409, 'Agent 状态已变化，请刷新后重试')
  }
  const eligible = new Set(state.runs.filter((run) => run.agent === input.agent && run.state === 'claimed' && !run.stopping)
    .map((run) => run.id))
  const results = []
  for (const id of ids) {
    if (!eligible.has(id)) {
      results.push({ id, status: 'skipped' })
      continue
    }
    try {
      const result = await hubRequest(config, '/v1/runs/' + id + '/cancel', { method: 'POST' })
      results.push({ id, status: result?.ok === true ? 'requested' : 'unconfirmed' })
    } catch (error) {
      results.push({ id, status: error.status === 409 ? 'skipped' : 'unconfirmed' })
    }
  }
  return { results }
}

async function answerCard(request) {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (type !== 'application/json') throw new OfficeError(415, '卡片回复必须使用 JSON')

  const { id, choice, text } = await request.json().catch(() => null) ?? {}
  if (!Number.isSafeInteger(id) || id < 1) throw new OfficeError(400, '卡片编号无效')
  if (choice !== undefined && (!Number.isSafeInteger(choice) || choice < 0)) {
    throw new OfficeError(400, '选项编号无效')
  }
  if (text !== undefined && typeof text !== 'string') throw new OfficeError(400, '回复内容必须是文字')
  const reply = text?.trim()
  if (reply && [...reply].length > 4000) throw new OfficeError(400, '回复最多 4000 字')

  const config = await readConfig()
  const { cards } = await visibleState(config)
  const card = cards.find((row) => row.id === id && row.state === 'open')
  if (!card) return { changed: false }

  if (card.kind === 'ask') {
    if (choice === undefined && !reply) throw new OfficeError(400, '请选择选项或填写回复')
    if (choice !== undefined && choice >= list(card.options).length) throw new OfficeError(400, '选项编号无效')
  } else if (card.kind !== 'notice' || choice !== undefined) {
    throw new OfficeError(400, '此卡片无法提交该回复')
  }

  const result = await hubRequest(config, '/v1/cards/' + id + '/answer', {
    method: 'POST',
    body: { choice, text: reply || undefined },
  })
  if (typeof result?.changed !== 'boolean') throw new OfficeError(502, 'Hub 未确认卡片处理结果')
  return { changed: result.changed }
}

const runState = {
  queued: '进入队列',
  claimed: '接单程序领取任务',
  unknown: '执行状态未知',
  done: '执行完成',
  nothing: '检查完成，无需处理',
  cancelled: '本轮已结束',
}

async function timeline(id) {
  const facts = await hubRequest(await readConfig(), '/v1/runs/' + id + '/why')
  if (!Array.isArray(facts)) throw new OfficeError(502, 'AutoLoop Hub 时间线格式不兼容')
  const rows = []
  let previous
  for (const fact of facts) {
    const timestamp = typeof fact?.at === 'number' ? fact.at : Date.parse(fact?.at)
    const date = new Date(timestamp)
    if (!Number.isFinite(date.getTime())) continue
    const at = date.toISOString()
    for (const change of list(fact.changes)) {
      const row = change?.row
      if (!row) continue
      if (change.table === 'runs' && String(change.key) === String(id)) {
        if (row.state !== previous?.state && Object.hasOwn(runState, row.state)) {
          const label = row.state === 'queued' && row.attempts > 0 ? '等待重试' : runState[row.state]
          rows.push({ at, event: label })
        }
        if (fact.type === 'started' && row.state === 'claimed' && row.session !== previous?.session) {
          rows.push({ at, event: previous?.session ? '更新执行会话' : '执行开始' })
        }
        if (row.cancel_at && !previous?.cancel_at) rows.push({ at, event: '收到停止请求' })
        previous = row
      } else if (change.table === 'cards' && Number(row.run_id) === id && fact.type === 'finish') {
        rows.push({ at, event: row.kind === 'ask' ? '提交待确认卡片' : '提交通知卡片' })
      }
    }
  }
  return rows
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

export function apply(ctx) {
  const registry = ctx.connection.fetch
  for (const [endpoint, method] of [['state', 'GET'], ['timeline', 'GET'], ['completed', 'GET'], ['stop', 'POST'], ['answer', 'POST']]) {
    const path = '/api/autoloop-agent-gui/' + endpoint
    ctx.effect(() => registry.register({
      path,
      methods: [method],
      requestBody: 'buffered',
      async fetch(request) {
        if (request.method !== method) return json({ error: '不支持此请求方式' }, 405)
        try {
          if (endpoint === 'state') return json(await state())
          if (endpoint === 'completed') {
            const { completed, agents } = await state(true)
            return json({ ...completed, agents })
          }
          if (endpoint === 'stop') return json(await stopRuns(request))
          if (endpoint === 'answer') return json(await answerCard(request))
          const raw = new URL(request.url).searchParams.get('id')
          const id = Number(raw)
          if (!/^[1-9]\d*$/.test(raw ?? '') || !Number.isSafeInteger(id)) {
            return json({ error: '执行编号无效' }, 400)
          }
          return json(await timeline(id))
        } catch (error) {
          if (error instanceof OfficeError) return json({ error: error.message }, error.status)
          return json({ error: 'AutoLoop 办公室服务无法读取状态' }, 502)
        }
      },
    }), path)
  }
}
