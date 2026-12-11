  const apiRoot = '/api/autoloop-agent-gui/'
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })

  function liveTime(value) {
    const date = Date.parse(value)
    return Number.isFinite(date) ? dateTime.format(date) : '—'
  }

  async function officeRequest(path, options = {}) {
    const response = await fetch(apiRoot + path, { credentials: 'same-origin', cache: 'no-store', ...options })
    const payload = await response.json().catch(() => null)
    if (!response.ok || payload === null) {
      throw new Error(payload?.error || 'DSH 未返回办公室数据')
    }
    return payload
  }

  function runStatus(run) {
    if (run.stopping && (run.state === 'claimed' || run.state === 'unknown')) return 'stopping'
    if (run.state === 'queued' && run.attempts > 0) return 'retrying'
    return ({
      queued: 'queued', claimed: 'running', unknown: 'unknown',
      done: 'done', nothing: 'nothing', cancelled: 'cancelled',
    })[run.state] || 'unknown'
  }

  function liveSnapshot(data) {
    const ruleNames = new Map(data.lines.map((line) => [line.id, line.name]))
    const rules = new Map(data.lines.map((line) => [line.id, line.agent]))
    const cards = data.cards.filter((card) => card.state === 'open')
    const priority = ['running', 'stopping', 'unknown', 'queued', 'retrying']
    const rows = data.agents.map((agent, index) => {
      const appearance = appearances[index % appearances.length]
      const tasks = data.runs.filter((run) => run.agent === agent.id).map((run) => ({
        id: String(run.id),
        title: ruleNames.get(run.rule) || run.rule || '未命名任务',
        summary: run.error || run.summary || run.events.find((event) => event.summary)?.summary || '暂无执行摘要',
        state: runStatus(run),
        started: run.claimedAt,
        version: [run.state, run.attempts, run.stopping, run.claimedAt, run.finishedAt, run.summary, run.error].join('/'),
      }))
      const active = tasks.filter((task) => priority.includes(task.state))
        .sort((a, b) => priority.indexOf(a.state) - priority.indexOf(b.state))
      const recent = tasks.filter((task) => !priority.includes(task.state)).slice(0, 4)
      const asks = cards.filter((card) => card.kind === 'ask' && rules.get(card.rule) === agent.id)
      const count = agent.totals.running || 0
      const state = active[0]?.state || (asks.length ? 'waiting' : !agent.online ? 'offline' : agent.limited ? 'limited' : 'idle')
      return {
        id: agent.id, name: agent.name || agent.id, role: agent.use || 'Agent',
        sprite: appearance.id, position: officePosition(index, data.agents.length), color: appearance.color,
        asks, count, state, totals: agent.totals, online: agent.online, seenAt: agent.seenAt,
        tasks: [...active, ...recent],
      }
    })
    return {
      rows, cards, ruleNames, lines: data.lines, runs: data.runs, sampledAt: data.now, time: liveTime(data.now), running: data.totals.running ?? 0,
      waiting: cards.filter((card) => card.kind === 'ask').length, done: data.totals.doneToday ?? 0,
      queued: data.totals.queued ?? 0, unknown: data.totals.unknown ?? 0,
    }
  }
