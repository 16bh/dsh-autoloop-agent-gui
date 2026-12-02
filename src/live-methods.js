    startLive() {
      this.showRules = false
      this.selected = null
      this.selectedRun = null
      this.timelineKey = null
      this.liveData = null
      this.liveError = ''
      this.nodes.cardFeedback.textContent = ''
      this.render()
      void this.refreshLive()
      this.poll = window.setInterval(() => this.refreshLive(), 20000)
    }

    stopLive() {
      window.clearInterval(this.poll)
      this.poll = undefined
      this.liveRequest?.abort()
      this.detailRequest?.abort()
      this.stopRequest?.abort()
      this.cardRequest?.abort()
      this.cardRequest = null
      if (this.nodes.cardDialog.open) this.nodes.cardDialog.close()
      this.metricRequest?.abort()
      if (this.nodes.metricDialog.open) this.nodes.metricDialog.close()
      this.stopRequest = null
      this.liveRequest = null
      this.detailRequest = null
      this.timelineKey = null
    }

    async refreshLive(replacePending = false) {
      if (!this.isConnected || (this.liveRequest && !replacePending)) return
      this.liveRequest?.abort()
      const controller = new AbortController()
      this.liveRequest = controller
      this.nodes.refresh.disabled = true
      try {
        const data = await officeRequest('state', { signal: controller.signal })
        if (this.liveRequest !== controller) return
        this.liveData = liveSnapshot(data)
        this.liveError = ''
      } catch (error) {
        if (this.liveRequest !== controller) return
        this.liveError = error.message
      } finally {
        if (this.liveRequest === controller) {
          this.liveRequest = null
          this.render()
        }
      }
    }

    showStopDialog() {
      const agent = this.liveData?.rows.find((row) => row.id === this.selected)
      const runs = agent?.tasks.filter((task) => task.state === 'running') || []
      if (this.liveError || this.stopRequest || runs.length === 0) return
      this.stopTarget = { agent: agent.id, ids: runs.map((run) => Number(run.id)) }
      this.nodes.stopTitle.textContent = '停止 ' + agent.name + ' 的执行？'
      this.nodes.stopList.replaceChildren(...runs.map((run) => element('li', null, '#' + run.id + ' · ' + run.title)))
      this.nodes.stopDialog.showModal()
    }

    async confirmStop() {
      const target = this.stopTarget
      this.stopTarget = null
      if (!target || this.stopRequest) return
      this.nodes.stopDialog.close()
      const controller = new AbortController()
      this.stopRequest = controller
      this.render()
      this.nodes.stopFeedback.textContent = '正在提交停止请求…'
      try {
        const { results } = await officeRequest('stop', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(target),
          signal: controller.signal,
        })
        if (this.stopRequest !== controller) return
        const counts = {
          requested: '已提交停止请求，等待接单程序确认',
          skipped: '状态已变化，已跳过',
          unconfirmed: '停止结果未确认，请查看实际状态',
        }
        this.nodes.stopFeedback.textContent = results.map(({ id, status }) => '#' + id + ' ' + counts[status]).join('。')
      } catch (error) {
        if (this.stopRequest !== controller) return
        this.nodes.stopFeedback.textContent = '停止请求未获确认。' + error.message
      } finally {
        if (this.stopRequest === controller) {
          await this.refreshLive(true)
          if (this.stopRequest === controller) {
            this.stopRequest = null
            this.render()
          }
        }
      }
    }

    renderCards(cards, selected) {
      const n = this.nodes
      n.cardsSection.hidden = cards.length === 0
      n.cardsTitle.textContent = '未处理卡片 · ' + cards.length
      const key = JSON.stringify([cards, selected?.asks.map((card) => card.id)])
      if (this.cardsKey === key) return
      this.cardsKey = key
      const matching = new Set((selected?.asks || []).map((card) => card.id))
      const ids = new Set(cards.map((card) => String(card.id)))
      const rows = new Map()
      for (const row of Array.from(n.cards.children)) {
        if (ids.has(row.dataset.card)) rows.set(row.dataset.card, row)
        else row.remove()
      }
      let next = n.cards.firstElementChild
      for (const card of cards) {
        const id = String(card.id)
        let row = rows.get(id)
        if (!row) {
          row = element('details')
          row.dataset.card = id
          row.open = card.kind === 'notice'
          const action = card.kind === 'ask' ? this.cardButton(card) : this.noticeActions(card)
          row.append(element('summary'), element('p'), element('small'), action)
        }
        const [title, body, info] = row.children
        title.textContent = (card.kind === 'ask' ? '待确认 · ' : '通知 · ') + (card.title || '未命名卡片')
        body.textContent = card.text || '暂无正文'
        info.textContent = [card.rule, liveTime(card.createdAt)].filter(Boolean).join(' · ')
        if (matching.has(card.id)) row.open = true
        if (row === next) next = next.nextElementSibling
        else n.cards.insertBefore(row, next)
      }
      if (matching.size) n.cardsSection.open = true
      if (!cards.length) n.cardsSection.open = false
    }

    async renderLiveTimeline(task) {
      const n = this.nodes
      const key = task && task.id + '/' + task.version
      if (key === this.timelineKey) return
      this.detailRequest?.abort()
      this.detailRequest = null
      this.timelineKey = key
      n.timeline.replaceChildren()
      n.timelineMessage.hidden = false
      n.timelineMessage.textContent = task ? '读取时间线…' : '暂无执行记录'
      if (!task) return
      const controller = new AbortController()
      this.detailRequest = controller
      try {
        const events = await officeRequest('timeline?id=' + encodeURIComponent(task.id), { signal: controller.signal })
        if (this.detailRequest !== controller) return
        n.timelineMessage.hidden = events.length > 0
        n.timelineMessage.textContent = '此轮暂无时间线事件'
        this.drawTimeline(events.map((event) => ({ ...event, time: liveTime(event.at) })), states[task.state].color)
      } catch (error) {
        if (this.detailRequest !== controller) return
        n.timelineMessage.textContent = error.message
        this.timelineKey = null
      } finally {
        if (this.detailRequest === controller) this.detailRequest = null
      }
    }

    drawTimeline(events, color) {
      this.nodes.timeline.replaceChildren(...events.map(({ time, event }, index) => {
        const item = element('li', 'event')
        const dot = element('span', 'dot')
        dot.style.setProperty('--dot', index === events.length - 1 ? color : '#85797d')
        item.append(dot, element('time', null, time), element('span', null, event))
        return item
      }))
    }

    renderLists(data) {
      const n = this.nodes
      const showRules = this.showRules
      n.showAgents.setAttribute('aria-pressed', String(!showRules))
      n.showRules.setAttribute('aria-pressed', String(showRules))
      n.agentPanel.hidden = showRules
      n.rulePanel.hidden = !showRules
      n.count.textContent = data ? showRules ? data.lines.length + ' 条' : data.rows.length + ' 个' : '—'
      n.emptyCrew.hidden = !data || data.rows.length > 0
      n.emptyRules.hidden = !data || data.lines.length > 0
      if (!showRules || this.rulesData === data) return

      this.rulesData = data
      const agentNames = new Map((data?.rows || []).map((agent) => [agent.id, agent.name]))
      n.rules.replaceChildren(...(data?.lines || []).map((line) => {
        const item = element('li', 'rule')
        const name = line.name || line.id
        const agent = agentNames.get(line.agent) || line.agent
        const triggers = [line.every && '定时 ' + line.every, line.types?.length && '事件 ' + line.types.join('、')]
          .filter(Boolean).join(' · ')
        item.append(element('strong', null, name))
        if (agent) item.append(element('span', null, 'Agent · ' + agent))
        if (triggers) item.append(element('span', null, triggers))
        if (line.next) item.append(element('span', null, '下次运行 · ' + liveTime(line.next)))
        return item
      }))
    }

    render() {
      const n = this.nodes
      const data = this.liveData
      const error = this.liveError
      n.mode.dataset.state = error ? 'error' : data ? 'online' : 'loading'
      n.connection.textContent = error ? data ? '数据未刷新' : '连接失败' : data ? '实况 · 已连接' : '正在连接'
      n.connectionMessage.hidden = !error
      n.connectionMessage.textContent = error && (data ? '保留上次成功读取的状态。' : '') + error
      n.refresh.disabled = Boolean(this.liveRequest)
      for (const key of ['running', 'waiting', 'queued', 'unknown', 'done', 'time']) {
        n[key].textContent = data?.[key] ?? '—'
        if (key !== 'time') n[key].parentElement.disabled = !data
      }
      const rows = data?.rows || []
      this.stage.toggleAttribute('data-crowded', rows.length > desks.length)
      const minWidth = rows.length <= officeSpots.length ? 0 : Math.ceil(Math.sqrt(rows.length * 1.7)) * 72
      this.stage.style.minWidth = minWidth + 'px'
      this.updatePeople(rows)
      const selected = rows.find((agent) => agent.id === this.selected) || rows[0]
      if (this.selected !== selected?.id) this.selectedRun = null
      this.selected = selected?.id
      this.renderLists(data)
      for (const agent of rows) this.renderAgent(agent)
      this.renderCards(data?.cards || [], selected)
      n.detail.hidden = !selected
      n.timelineSection.hidden = !selected
      const tasks = selected?.tasks || []
      n.stopRun.hidden = !tasks.some((task) => task.state === 'running')
      n.stopRun.disabled = Boolean(error || this.stopRequest)
      const task = tasks.find((run) => run.id === this.selectedRun) || tasks[0]
      this.selectedRun = task?.id
      if (selected) {
        this.renderParallel({ id: selected.id, parallel: tasks.length > 1 ? tasks : null })
        const status = states[task?.state || selected.state]
        n.detail.style.setProperty('--state', status.color)
        n.status.textContent = status.label
        n.title.textContent = task?.title || '暂无执行记录'
        n.identity.textContent = selected.name + ' · ' + selected.role
          + (selected.online === false && selected.state !== 'offline' ? ' · 接单程序离线' : '')
        n.summary.textContent = task?.summary || (selected.seenAt ? '最近心跳 ' + liveTime(selected.seenAt) : '暂无接单程序心跳')
        const elapsed = task?.state === 'running' ? Date.parse(data.sampledAt) - Date.parse(task.started) : NaN
        n.elapsed.hidden = !Number.isFinite(elapsed)
        n.elapsed.textContent = n.elapsed.hidden ? '' : '已运行 ' + formatDuration(Math.max(0, Math.floor(elapsed / 1000)))
        const asks = selected.asks.length
        n.question.hidden = asks === 0
        n.question.textContent = asks + ' 张待确认卡片'
        n.taskHeading.textContent = tasks.length > 0 ? '执行记录' : 'Agent 状态'
      }
      if (error && task && task.id + '/' + task.version !== this.timelineKey) {
        this.detailRequest?.abort()
        this.detailRequest = null
        n.timeline.replaceChildren()
        n.timelineMessage.hidden = false
        n.timelineMessage.textContent = '中台连接恢复后可读取此轮时间线'
      } else if (!error) {
        void this.renderLiveTimeline(task)
      }
    }

    updatePeople(rows) {
      const key = JSON.stringify(rows.map(({ id, name }) => [id, name]))
      if (key === this.peopleKey) return
      this.peopleKey = key
      for (const { button } of this.people.values()) button.remove()
      this.people.clear()
      this.agents.clear()
      this.nodes.crew.replaceChildren()
      for (const agent of rows) this.addAgent(agent)
    }
