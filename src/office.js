(() => {
  const panelId = 'dsh-autoloop-agent-gui'
  const tag = 'dsh-autoloop-agent-gui-panel'
  const nameplateKey = 'dsh-autoloop-agent-gui:show-nameplates'
  const art = ASSET_DATA
  const taskCounters = [
    { key: 'doneToday', label: '今日完成', symbol: '✓', color: 'var(--ice)' },
    { key: 'running', label: '进行中', symbol: '▶', color: 'var(--mint)' },
    { key: 'failedToday', label: '今日失败', symbol: '×', color: 'var(--rose)' },
  ]

  const states = {
    running: { label: '执行中', color: '#92dfb3', symbol: '⌨' },
    queued: { label: '排队中', color: '#d2aaff', symbol: '…' },
    waiting: { label: '待确认', color: '#ffd18a', symbol: '?' },
    idle: { label: '待命', color: '#a8cce4', symbol: '' },
    retrying: { label: '等待重试', color: '#d2aaff', symbol: '↻' },
    unknown: { label: '状态未知', color: '#ffc68b', symbol: '!' },
    stopping: { label: '正在停止', color: '#ffc68b', symbol: '…' },
    offline: { label: '离线', color: '#a5a4a6', symbol: '×' },
    limited: { label: '用量受限', color: '#ffc68b', symbol: '!' },
    nothing: { label: '无需处理', color: '#a8cce4', symbol: '' },
    cancelled: { label: '已结束', color: '#a5a4a6', symbol: '×' },
    done: { label: '已完成', color: '#92dfb3', symbol: '✓' },
  }

  const appearances = [
    { id: 'mint', color: '#92dfb3' },
    { id: 'violet', color: '#d2aaff' },
    { id: 'amber', color: '#ffd18a' },
    { id: 'ice', color: '#a8cce4' },
  ]
  const desks = [[31, 48], [79, 57], [31, 77], [74, 78]]
  const officeSpots = [
    [25, 46], [78, 53], [25, 74], [73, 80],
    [39, 49], [55, 47], [67, 49], [89, 54],
    [16, 58], [29, 59], [44, 60], [57, 61], [71, 65], [85, 67],
    [15, 76], [39, 74], [53, 75], [85, 80], [55, 88],
  ]

  function officePosition(index, count) {
    if (count <= desks.length) return desks[index]
    if (count <= officeSpots.length) return officeSpots[index]
    const columns = Math.ceil(Math.sqrt(count * 1.7))
    const rows = Math.ceil(count / columns)
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, count - row * columns)
    const y = 41 + row * 46 / Math.max(1, rows - 1)
    return [inRow === 1 ? 50 : 16 + (index % columns) * 68 / (inRow - 1), y]
  }

  function formatDuration(seconds) {
    const minutes = Math.floor(seconds / 60)
    const remainder = seconds % 60
    return minutes ? minutes + ' 分 ' + remainder + ' 秒' : remainder + ' 秒'
  }

LIVE_SOURCE

  function element(name, className, value) {
    const node = document.createElement(name)
    if (className) node.className = className
    if (value !== undefined) node.textContent = value
    return node
  }

  function sprite(id, className) {
    const img = element('img', className)
    img.src = art.sprites[id]
    img.alt = ''
    img.draggable = false
    return img
  }

  const styleText = OFFICE_CSS
  const markup = OFFICE_MARKUP

  class AutoLoopOffice extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) {
        this.startLive()
        return
      }
      const root = this.attachShadow({ mode: 'open' })
      root.innerHTML = markup
      root.prepend(element('style', null, styleText))
      this.stage = root.querySelector('.stage')
      this.stage.style.backgroundImage = 'url("' + art.office + '")'
      this.nodes = Object.fromEntries(
        Array.from(root.querySelectorAll('[data-ui]'), (node) => [node.dataset.ui, node]),
      )
      this.nodes.counterLegend.replaceChildren(...taskCounters.map(({ label, symbol, color }) => {
        const item = element('span', 'task-counter', symbol + ' ' + label)
        item.style.setProperty('--counter-color', color)
        return item
      }))
      this.people = new Map()
      this.agents = new Map()
      this.nodes.refresh.addEventListener('click', () => this.refreshLive())
      this.nodes.showAgents.addEventListener('click', () => {
        this.showRules = false
        this.renderLists(this.liveData)
      })
      this.nodes.showRules.addEventListener('click', () => {
        this.showRules = true
        this.renderLists(this.liveData)
      })
      const showNameplates = this.nodes.showNameplates
      try {
        showNameplates.checked = localStorage.getItem(nameplateKey) !== '0'
      } catch {
        // The default still works if the host denies local storage.
      }
      this.stage.toggleAttribute('data-hide-nameplates', !showNameplates.checked)
      showNameplates.addEventListener('change', () => {
        this.stage.toggleAttribute('data-hide-nameplates', !showNameplates.checked)
        try {
          localStorage.setItem(nameplateKey, showNameplates.checked ? '1' : '0')
        } catch {
          // Keep the selected display for this panel.
        }
      })
      for (const button of root.querySelectorAll('[data-metric]')) {
        button.disabled = true
        button.addEventListener('click', () => this.showMetric(button.dataset.metric))
      }
      this.nodes.metricDialog.addEventListener('close', () => this.metricRequest?.abort())
      this.nodes.cardForm.addEventListener('submit', (event) => {
        event.preventDefault()
        void this.submitCard()
      })
      this.nodes.cardText.addEventListener('input', () => { this.nodes.cardError.textContent = '' })
      this.nodes.cardCancel.addEventListener('click', () => this.nodes.cardDialog.close())
      this.nodes.cardDialog.addEventListener('cancel', (event) => {
        if (this.cardRequest) event.preventDefault()
      })
      this.nodes.stopRun.addEventListener('click', () => this.showStopDialog())
      this.nodes.confirmStop.addEventListener('click', () => this.confirmStop())
      this.nodes.stopDialog.addEventListener('close', () => { this.stopTarget = null })
      this.startLive()
    }

    disconnectedCallback() {
      this.stopLive()
    }

    addAgent(agent) {
      const person = element('button', 'person')
      person.type = 'button'
      person.dataset.agent = agent.id
      const bubble = element('span', 'bubble')
      bubble.setAttribute('aria-hidden', 'true')
      const deskRule = element('span', 'desk-rule')
      const stats = element('span', 'person-stats')
      stats.setAttribute('aria-hidden', 'true')
      const counters = taskCounters.map(({ symbol, color }) => {
        const counter = element('span', 'task-counter')
        const value = element('span')
        counter.style.setProperty('--counter-color', color)
        counter.append(element('span', null, symbol), value)
        stats.append(counter)
        return value
      })
      person.append(sprite(agent.sprite, 'sprite'), bubble, element('span', 'tag', agent.name), deskRule, stats)

      const row = element('button', 'agent')
      row.type = 'button'
      row.dataset.agent = agent.id
      const status = element('span', 'status')
      const rowRule = element('span', 'agent-rule')
      const identity = element('span', 'agent-identity')
      identity.append(element('span', 'agent-name', agent.name), rowRule)
      row.append(sprite(agent.sprite), identity, status, element('span', 'arrow', '›'))

      for (const button of [person, row]) {
        button.style.setProperty('--agent', agent.color)
        button.addEventListener('click', () => {
          this.selected = agent.id
          this.selectedRun = null
          this.render()
          if (button === person && !this.showRules) {
            const crew = this.nodes.crew
            const viewport = crew.getBoundingClientRect()
            const target = row.getBoundingClientRect()
            if (target.top < viewport.top) crew.scrollTop += target.top - viewport.top
            if (target.bottom > viewport.bottom) crew.scrollTop += target.bottom - viewport.bottom
          }
        })
      }

      this.people.set(agent.id, { button: person, bubble, rule: deskRule, counters })
      this.agents.set(agent.id, { button: row, status, rule: rowRule })
      this.stage.append(person)
      this.nodes.crew.append(row)
    }

    renderAgent(agent) {
      const status = states[agent.state]
      const selected = agent.id === this.selected
      const { button: person, bubble, rule: deskRule, counters } = this.people.get(agent.id)
      const { button: row, status: label, rule: rowRule } = this.agents.get(agent.id)
      const running = agent.tasks.filter((task) => task.state === 'running')
      const ruleName = running[0]?.title || ''
      for (const rule of [deskRule, rowRule]) {
        rule.hidden = !ruleName
        rule.textContent = ruleName
      }
      const [x, y] = agent.position
      person.style.setProperty('--x', x + '%')
      person.style.setProperty('--y', y + '%')
      person.style.setProperty('--z', String(Math.round(y)))
      const asks = agent.asks?.length || 0
      person.toggleAttribute('data-ask', asks > 0)
      bubble.textContent = asks ? '?' : status.symbol
      const counterLabels = taskCounters.map(({ key, label }, index) => {
        const value = agent.totals[key]
        counters[index].textContent = value ?? '—'
        return label + ' ' + (value ?? '暂不可用')
      })
      const statusText = status.label + (agent.count > 1 ? ' · ' + agent.count : '')
      const ruleNames = [...new Set(running.map((task) => task.title))]
      const description = [agent.name, statusText, ...ruleNames].join(' · ')
      for (const button of [person, row]) {
        const accessibleLabel = button === person ? [description, ...counterLabels].join(' · ') : description
        button.title = accessibleLabel
        button.dataset.state = agent.state
        button.classList.toggle('selected', selected)
        button.setAttribute('aria-pressed', String(selected))
        button.setAttribute('aria-label', accessibleLabel)
        button.style.setProperty('--state', status.color)
      }
      label.textContent = statusText + (asks && agent.state !== 'waiting' ? ' · ?' : '')
    }

    renderParallel(agent) {
      const list = this.nodes.parallel
      const key = JSON.stringify([agent.id, (agent.parallel || []).map((run) => [run.id, run.title, run.state])])
      if (this.parallelKey !== key) {
        this.parallelKey = key
        list.hidden = !agent.parallel
        list.replaceChildren(...(agent.parallel || []).map((run) => {
          const button = element('button', 'run-button')
          button.type = 'button'
          button.dataset.run = run.id
          button.append(element('span', null, run.title), element('span', null, (run.state ? states[run.state].label + ' · ' : '') + '#' + run.id))
          button.addEventListener('click', () => {
            this.selectedRun = run.id
            this.render()
          })
          return button
        }))
      }
      const active = this.selectedRun || agent.parallel?.[0]?.id
      for (const button of list.children) button.setAttribute('aria-pressed', String(button.dataset.run === active))
    }

LIVE_METHODS

  }

  if (window.__ModuleLoader__) {
    window.__ModuleLoader__.load({
      id: 'dsh-autoloop-agent-gui',
      factory(require) {
        const h = require('react').createElement
        return {
          inject: ['slots'],
          apply(ctx) {
            if (!customElements.get(tag)) customElements.define(tag, AutoLoopOffice)
            ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
              name: 'sidebar.panellist',
              id: panelId,
              order: 71,
              label: 'AutoLoop Agent',
            }, () => h('span', { 'aria-hidden': true, style: { fontSize: '22px', lineHeight: 1 } }, '∞')))
            ctx.slots.inject('main', () => ctx.slots.register({
              key: panelId,
              name: 'main',
            }, () => h(tag, null)))
          },
        }
      },
    })
  }
})()
