    cardButton(card) {
      const button = element('button', 'control card-button', '处理')
      button.type = 'button'
      button.addEventListener('click', () => this.showCardDialog(card))
      return button
    }

    noticeActions(card) {
      const form = element('form', 'notice-form')
      const actions = element('div', 'notice-actions')
      const submit = element('button', 'control primary card-button', '标记已处理')
      const addNote = element('button', 'control card-button note-toggle', '添加说明')
      const noteLabel = element('label', 'notice-note', '处理说明（选填）')
      const note = element('textarea', 'card-input')
      const feedback = element('p', 'card-feedback')
      submit.type = 'submit'
      addNote.type = 'button'
      addNote.setAttribute('aria-expanded', 'false')
      noteLabel.hidden = true
      note.rows = 2
      feedback.setAttribute('role', 'status')
      noteLabel.append(note)
      actions.append(submit, addNote)
      form.append(noteLabel, actions, feedback)

      addNote.addEventListener('click', () => {
        noteLabel.hidden = !noteLabel.hidden
        addNote.textContent = noteLabel.hidden ? '添加说明' : '收起说明'
        addNote.setAttribute('aria-expanded', String(!noteLabel.hidden))
        if (!noteLabel.hidden) note.focus()
      })
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        const text = noteLabel.hidden ? '' : note.value.trim()
        void this.sendCardAnswer(card, { text }, feedback, [submit, addNote, note])
      })
      return form
    }

    showCardDialog(card) {
      const n = this.nodes
      if (n.cardDialog.open || this.cardRequest) return
      this.cardTarget = card
      const choices = (card.options || []).map((label, index) => {
        const button = element('button', 'card-choice', label)
        button.type = 'button'
        button.dataset.choice = index
        button.setAttribute('aria-pressed', 'false')
        button.addEventListener('click', () => {
          const selected = n.cardOptions.querySelector('[aria-pressed="true"]')
          selected?.setAttribute('aria-pressed', 'false')
          if (selected !== button) button.setAttribute('aria-pressed', 'true')
          n.cardError.textContent = ''
        })
        return button
      })
      n.cardSubject.textContent = card.title || '未命名卡片'
      n.cardPrompt.textContent = card.text || ''
      n.cardChoices.hidden = choices.length === 0
      n.cardOptions.replaceChildren(...choices)
      n.cardText.value = ''
      n.cardText.disabled = n.cardCancel.disabled = n.cardSubmit.disabled = false
      n.cardError.textContent = ''
      n.cardDialog.showModal()
      const firstField = choices[0] || n.cardText
      firstField.focus()
    }

    async submitCard() {
      const n = this.nodes
      if (!n.cardDialog.open || this.cardRequest) return
      const selected = n.cardOptions.querySelector('[aria-pressed="true"]')
      const choice = selected ? Number(selected.dataset.choice) : undefined
      const text = n.cardText.value.trim()
      if (choice === undefined && !text) {
        n.cardError.textContent = '请选择选项或填写回复'
        return
      }
      const card = this.cardTarget
      const controls = [...n.cardOptions.children, n.cardText, n.cardCancel, n.cardSubmit]
      await this.sendCardAnswer(card, { choice, text }, n.cardError, controls, (message) => {
        n.cardDialog.close()
        if (n.metricDialog.open) {
          const cards = (this.liveData?.cards || []).filter((row) => row.id !== card.id)
          this.renderWaitingCards(cards, message)
        }
      })
    }

    async sendCardAnswer(card, { choice, text }, feedback, controls, onSuccess) {
      if (this.cardRequest) return
      if ([...text].length > 4000) {
        feedback.textContent = '回复最多 4000 字'
        return
      }

      const controller = new AbortController()
      this.cardRequest = controller
      for (const control of controls) control.disabled = true
      feedback.textContent = '正在提交…'
      try {
        const { changed } = await officeRequest('answer', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: card.id, choice, text: text || undefined }),
          signal: controller.signal,
        })
        if (this.cardRequest !== controller) return
        const message = changed
          ? card.kind === 'ask' ? '回复已提交给 AutoLoop' : '通知已标记为已处理'
          : '卡片已处理或已不可用'
        await this.refreshLive(true)
        if (this.cardRequest !== controller) return
        feedback.textContent = ''
        this.nodes.cardFeedback.textContent = message
        onSuccess?.(message)
      } catch (error) {
        if (this.cardRequest === controller) feedback.textContent = error.message
      } finally {
        if (this.cardRequest === controller) {
          this.cardRequest = null
          for (const control of controls) control.disabled = false
        }
      }
    }

    renderWaitingCards(cards, message = '') {
      const n = this.nodes
      const rows = cards.filter((card) => card.kind === 'ask').map((card) => {
        const item = element('details')
        item.append(element('summary', null, card.title || '未命名卡片'))
        item.append(element('p', null, card.text || '暂无正文'), this.cardButton(card))
        return item
      })
      n.metricTitle.textContent = '待确认 · ' + rows.length
      n.metricList.replaceChildren(...rows)
      n.metricMessage.textContent = message || (rows.length === 0 ? '暂无待确认卡片' : '')
    }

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
        this.renderWaitingCards(snapshot.cards)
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
