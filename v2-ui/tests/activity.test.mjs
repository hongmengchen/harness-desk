import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { launch, setup, button, last, shot } from './fixture.mjs'

let browser
before(async () => {
  browser = await launch()
})
after(async () => browser?.close())

test('活动窗仅接收来源、状态和时间，可取消置顶、返回和关闭', async (t) => {
  const page = await setup(t, browser, { activity: true, width: 316, height: 408 })
  await page.getByText('暂无待处理动态').waitFor()
  await page.evaluate(() => {
    window.activity = [
      { id: 'harness-sessions', status: 'waiting', at: 1000 },
      { id: 'harness-local', status: 'service-error', at: 2000 },
    ]
  })
  await button(page, '刷新').click()
  await page.getByText('服务异常').waitFor()
  assert.deepEqual(await page.locator('.hd-signal strong').allTextContents(), ['本地服务', '会话'])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await shot(page, 'activity')
  await button(page, '取消置顶').click()
  await button(page, '窗口置顶').waitFor()
  assert.deepEqual(await last(page, 'monitor_pin'), { pinned: false })
  await page.getByText('等待操作').click()
  assert.deepEqual(await last(page, 'monitor_focus'), { id: 'harness-sessions' })
  await button(page, '关闭').click()
  assert.deepEqual(await page.evaluate(() => [...new Set(calls.map(([key]) => key))]), [
    'monitor_read',
    'monitor_pin',
    'monitor_focus',
    'monitor_close',
  ])
})

test('侧窗刷新失败保留上次结果，手动重试后消除已恢复的状态', async (t) => {
  const page = await setup(t, browser, { activity: true })
  await page.getByText('暂无待处理动态').waitFor()
  await page.evaluate(() => (window.activity = [{ id: 'kube-token', status: 'credential', at: 1000 }]))
  await button(page, '刷新').click()
  await page.getByText('凭据需要检查').waitFor()
  await page.evaluate(() => (window.fail.monitor_read = 'test'))
  await button(page, '刷新').click()
  await page.getByRole('alert').waitFor()
  assert.equal(await page.getByText('凭据需要检查').isVisible(), true)
  await page.evaluate(() => {
    window.activity = []
    delete window.fail.monitor_read
  })
  await button(page, '刷新').click()
  await page.getByText('暂无待处理动态').waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)
})

test('主窗口过滤动态中的详情，重复状态去重，点击已启用的工具时定位原会话', async (t) => {
  const page = await setup(t, browser)
  await button(page, '打开动态侧窗').click()
  await page.evaluate(() => {
    emit('hd-alert', {
      id: 'harness-sessions',
      title: 'demo',
      message: 'demo',
      data: { id: 'a', provider: 'claude', live: 'waiting' },
    })
    emit('hd-monitor-focus', 'harness-sessions')
  })
  await page.frameLocator('iframe[title="Harness Sessions"]').getByLabel('编辑').waitFor()
  await page
    .frame({ url: /harness-sessions.html$/ })
    .waitForFunction(() => received.some((m) => m.event === 'focus' && m.value?.id === 'a'))
  assert.deepEqual(await last(page, 'monitor_record'), { id: 'harness-sessions', status: 'waiting' })
  await page.evaluate(() => {
    const issue = { id: 'git-branch-manager', event: 'state', value: { jobs: { demo: { failures: 2 } } } }
    emit('hd-plugin', issue)
    emit('hd-plugin', issue)
    emit('hd-plugin', { ...issue, value: { jobs: { demo: {} } } })
  })
  assert.deepEqual(
    await page.evaluate(() => calls.filter(([name]) => name === 'monitor_record').map(([, v]) => v)),
    [
      { id: 'harness-sessions', status: 'waiting' },
      { id: 'git-branch-manager', status: 'sync-error' },
      { id: 'git-branch-manager', status: 'clear' },
    ],
  )
  assert.equal(await page.evaluate(() => calls.filter(([name]) => name === 'monitor_open').length), 1)
})
