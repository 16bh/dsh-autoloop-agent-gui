    async showMetric(metric) {
      const n = this.nodes
      const snapshot = this.liveData
      if (!snapshot || n.metricDialog.open) return
      const names = { running: '执行中', waiting: '待确认', queued: '排队中', unknown: '状态未知', done: '今日完成' }
      const runState = { running: 'claimed', queued: 'queued', unknown: 'unknown' }
      n.metricTitle.textContent = names[metric] + ' · ' + snapshot[metric]
      n.metricList.replaceChildren()
      n.metricMessage.textContent = ''
      n.metricDialog.showModal()
      if (metric === 'waiting') {
        const rows = snapshot.cards.filter((card) => card.kind === 'ask').map((card) => {
          const item = element('details')
          item.append(element('summary', null, card.title || '未命名卡片'))
          item.append(element('p', null, card.text || '暂无正文'))
          return item
        })
        n.metricList.replaceChildren(...rows)
        if (rows.length === 0) n.metricMessage.textContent = '暂无待确认卡片'
        return
      }

      let runs = snapshot.runs.filter((run) => run.state === runState[metric])
      let agents = snapshot.rows
      if (metric === 'done') {
        const controller = new AbortController()
        this.metricRequest = controller
        n.metricMessage.textContent = '正在读取今日完成记录…'
        try {
          const result = await officeRequest('completed', { signal: controller.signal })
          if (controller.signal.aborted) return
          runs = result.rows
          agents = result.agents
          n.metricTitle.textContent = names.done + ' · ' + result.expected
          n.metricMessage.textContent = runs.length === result.expected ? '' : '已读取 ' + runs.length + ' 条。统计与列表暂未对齐。'
        } catch (error) {
          if (!controller.signal.aborted) n.metricMessage.textContent = error.message
          return
        } finally {
          if (this.metricRequest === controller) this.metricRequest = null
        }
      }
      const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]))
      n.metricList.replaceChildren(...runs.map((run) => {
        const item = element('details')
        item.open = metric === 'done'
        const title = snapshot.ruleNames.get(run.rule) || run.rule || '未命名任务'
        const time = run.finishedAt || run.claimedAt || run.createdAt
        const label = run.stopping ? ' · 正在停止' : metric === 'queued' && run.attempts > 0 ? ' · 等待重试' : ''
        const agent = agentNames.get(run.agent) || '历史执行者'
        const summary = element('summary', null, '#' + run.id + ' · ' + title + label)
        summary.append(element('small', null, agent + ' · ' + liveTime(time)))
        item.append(summary, element('p', null, run.error || run.summary || '暂无执行摘要'))
        return item
      }))
      if (runs.length === 0 && !n.metricMessage.textContent) n.metricMessage.textContent = '暂无记录'
    }
