import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import inc from 'semver/functions/inc.js'
import { launch, setup, button, shot } from './fixture.mjs'

let browser
before(async () => { browser = await launch() })
after(async () => browser?.close())

const minDeskVersion = inc(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version,'minor')
const catalog = [
  { id: 'harness-connect', name: 'Harness Connect', label: '设备互联', version: '3.0.0',
    minDeskVersion, requiresDeskUpdate: true, permissions: ['lan'], notes: '局域网配对' },
  { id: 'future-plugin', name: 'Future Plugin', version: '1.0.0', requiresDeskUpdate: true },
  { id: 'harness-sessions', name: 'Harness Sessions', version: '2.5.0', minDeskVersion,
    requiresDeskUpdate: true, permissions: ['project.read'] }
]
const installs = p => p.evaluate(() => window.calls.filter(([key]) => key === 'hd_install').map(([,args]) => args.id))

test('旧 HD 可发现和搜索新插件，更新入口只导航到应用更新', async t => {
  const p = await setup(t, browser, { catalog })
  await button(p, '插件').click()
  await p.getByRole('button', { name: /^发现\s*3/ }).click()
  await p.getByText('需更新 HD', {exact:true}).waitFor()
  await shot(p, 'requires-update')
  const search = p.getByRole('searchbox', { name: '搜索插件' })
  for(const query of ['设备互联','harness-connect','Harness Connect']){
    await search.fill(query)
    await p.getByText(`需 HD ${minDeskVersion} 或更高版本`).waitFor()
    assert.equal(await p.locator('.plugin-item').count(),1)
    assert.equal(await button(p,'安装').count(),0)
  }
  await button(p,'管理 Harness Connect').click()
  const sheet=p.getByRole('dialog')
  await sheet.getByText(/当前 HD/).waitFor()
  await sheet.getByText(/局域网配对/).waitFor()
  assert.equal(await sheet.getByRole('button',{name:/安装 v/}).count(),0)
  await sheet.getByRole('button',{name:'更新 HD'}).click()
  await p.getByText(/更新并重启 Harness Desk 后/).waitFor()
  assert.ok(await button(p, '检查更新').evaluate(e=>document.activeElement===e))
  assert.deepEqual(await installs(p),[])
  assert.equal(await p.evaluate(()=>window.calls.some(([key])=>key==='hd_update')),false)
})

test('需要升级 HD 的新版不参与自动更新，保留已安装版本与管理操作', async t => {
  const p = await setup(t, browser, { catalog })
  await button(p, '插件').click()
  const row = p.locator('.plugin-item').filter({hasText:'Harness Sessions'})
  await row.getByText(`需 HD ${minDeskVersion} 或更高版本`).waitFor()
  await row.getByText('v2.0.0',{exact:true}).waitFor()
  await row.getByRole('button',{name:'打开'}).click()
  await p.frameLocator('iframe[title="Harness Sessions"]').getByLabel('编辑').waitFor()
  await button(p,'插件').click()
  await button(p,'管理 Harness Sessions').click()
  await p.getByText(/已安装的版本仍可使用/).waitFor()
  assert.equal(await p.getByRole('button',{name:/更新至 v/}).count(),0)
  await p.keyboard.press('Escape')
  await p.getByRole('button',{name:/^可更新\s*0/}).click()
  await p.getByText('暂无可用更新').waitFor()
  assert.deepEqual(await installs(p),[])
})

test('全部更新只安装当前 HD 支持的版本', async t => {
  const p = await setup(t,browser,{catalog:[...catalog,
    {id:'skill-stats',name:'Skill Stats',version:'2.3.0',requiresDeskUpdate:false,permissions:['project.read']}
  ],autoUpdate:false})
  await button(p,'插件').click()
  await button(p,'全部更新 (1)').click()
  await p.getByText(/已全部更新 1 个插件/).waitFor()
  assert.deepEqual(await installs(p),['skill-stats'])
})
