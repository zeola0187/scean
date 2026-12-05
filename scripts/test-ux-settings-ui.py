"""UX 2.0 settings center: browser acceptance against the real Host harness.

Starts scripts/ux-settings-harness.mjs (real SceanHost, synthetic engine and
catalog, no network, no paid model) and drives the compiled Stage v2 document
with Playwright. Every UI claim about effective models is cross-checked with the
Runtime's own route plan (/debug/routes), never with the UI's own state.

usage: python scripts/test-ux-settings-ui.py [--shots DIR] [--chrome PATH]
"""
import asyncio, json, os, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright, expect

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('SCEAN_UX_TEST_PORT', '8790'))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
CHROME = sys.argv[sys.argv.index('--chrome') + 1] if '--chrome' in sys.argv else '/usr/bin/google-chrome'
results = []

def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + (('  — ' + detail) if detail and not ok else ''))

def get(path):
    with urllib.request.urlopen(f'http://127.0.0.1:{PORT}{path}') as r:
        return json.loads(r.read())

async def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        await page.screenshot(path=os.path.join(SHOTS, name + '.png'))

async def main():
    proc = subprocess.Popen(['node', 'scripts/ux-settings-harness.mjs', f'--port={PORT}'], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    line = proc.stdout.readline()
    info = json.loads(line)
    run_id = info['run']
    check('harness started with a real Run', bool(run_id), line)
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx = await browser.new_context(viewport={'width': 1440, 'height': 900})
            page = await ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto(f'http://127.0.0.1:{PORT}/')
            f = page.frame_locator('#stage')
            await expect(f.locator('.reader-bar')).to_be_visible(timeout=15000)
            await shot(page, 'new-01-reader-desktop')

            # --- entry points --------------------------------------------------
            await f.locator('button.settings-btn').click()
            layer = f.locator('.sc-layer')
            await expect(layer).to_be_visible()
            await expect(f.locator('.sc-table')).to_be_visible()
            check('reader gear opens the settings center on Agent 中心', await f.locator('.sc-section-head h2').inner_text() == 'Agent 中心')
            check('no stray "null" text in the Agent center', 'null' not in await f.locator('.sc-section-body').inner_text())
            rows = await f.locator('.sc-table tbody tr').count()
            check('overview lists all 10 Agents (incl. Adjudicator)', rows == 10, str(rows))
            await shot(page, 'new-02-agents-overview-run')

            # UI effective values == Runtime plan
            routes = get('/debug/routes')[run_id]
            writer_cell = await f.locator('.sc-table tbody tr').nth(3).inner_text()
            check('Writer effective model in UI matches Runtime route', routes['writer']['requested']['model'] in writer_cell, writer_cell)
            adj_cell = await f.locator('.sc-table tbody tr').nth(5).inner_text()
            check('Adjudicator shows inheritance from 結算', '繼承 結算' in adj_cell and routes['adjudicate']['selectionSource'] == 'inherit_stat', adj_cell)

            # --- run override for Writer ----------------------------------------
            await f.locator('.sc-table tbody tr').nth(3).click()
            await expect(f.locator('.sc-detail-head h3')).to_contain_text('正文')
            model_select = f.locator('.sc-agent-detail select').first
            await model_select.select_option(json.dumps(['deepseek-official', 'deepseek-pro'], separators=(',', ':')))
            await expect(f.locator('.sc-agent-detail').get_by_label('Reasoning', exact=True)).to_be_visible()
            await f.locator('.sc-agent-detail').get_by_label('Reasoning', exact=True).select_option('high')
            await expect(f.locator('.sc-savebar')).to_be_visible()
            check('unsaved bar counts changed Agents', '1 個 Agent' in await f.locator('.sc-savebar-text').inner_text())
            await shot(page, 'new-03-agent-detail-writer-unsaved')
            await f.locator('.sc-savebar .primary').click()
            await page.wait_for_timeout(1200)
            routes = get('/debug/routes')
            w = routes[run_id]['writer']
            check('run override saved: Runtime uses deepseek-pro/high from run_agent', w['requested']['model'] == 'deepseek-pro' and w['requested'].get('reasoningEffort') == 'high' and w['selectionSource'] == 'run_agent', json.dumps(w))
            check('global plan is unaffected by the run override', routes['@global']['writer']['requested']['model'] == 'deepseek-flash')
            writer_cell = await f.locator('.sc-table tbody tr').nth(3).inner_text()
            check('UI shows the override as 此演出 with the Runtime model', 'deepseek-pro' in writer_cell and '此演出' in writer_cell, writer_cell)

            # --- global change does not overwrite the run override ---------------
            await f.locator('.sc-scope .sc-seg button', has_text='全域預設').click()
            await expect(f.locator('.sc-notice', has_text='全域預設套用到所有')).to_be_visible()
            await f.locator('.sc-table tbody tr').nth(3).click()
            await f.locator('.sc-agent-detail select').first.select_option(json.dumps(['openrouter', 'qwen/qwen3-235b'], separators=(',', ':')))
            await f.locator('.sc-table tbody tr').nth(0).click()
            await f.locator('.sc-agent-detail select').first.select_option(json.dumps(['deepseek-official', 'deepseek-pro'], separators=(',', ':')))
            await shot(page, 'new-04-agents-global-unsaved')
            await f.locator('.sc-savebar .primary').click()
            await page.wait_for_timeout(1200)
            routes = get('/debug/routes')
            check('global save applies to the global plan', routes['@global']['writer']['requested']['model'] == 'qwen/qwen3-235b' and routes['@global']['director']['requested']['model'] == 'deepseek-pro')
            check('global save keeps the run Writer override', routes[run_id]['writer']['requested']['model'] == 'deepseek-pro' and routes[run_id]['writer']['selectionSource'] == 'run_agent')
            check('run Director now inherits the global value', routes[run_id]['director']['requested']['model'] == 'deepseek-pro' and routes[run_id]['director']['selectionSource'] == 'global_agent')
            check('Architect inherits the new Director model', routes[run_id]['architect']['requested']['model'] == 'deepseek-pro')

            # --- restore inheritance on the run truly removes the override --------
            await f.locator('.sc-scope .sc-seg button', has_text='此演出').click()
            await expect(f.locator('.sc-notice', has_text='正在調整')).to_be_visible()
            await f.locator('.sc-table tbody tr').nth(3).click()
            await f.locator('.sc-detail-head button', has_text='恢復繼承').click()
            await f.locator('.sc-savebar .primary').click()
            await page.wait_for_timeout(1200)
            routes = get('/debug/routes')
            w = routes[run_id]['writer']
            check('restore inheritance removes the run override (now global_agent, global model)', w['selectionSource'] == 'global_agent' and w['requested']['model'] == 'qwen/qwen3-235b', json.dumps(w))

            # --- PostStat strategy only in run scope ----------------------------
            await f.locator('.sc-table tbody tr').nth(4).click()
            await expect(f.locator('.sc-agent-detail', has_text='PostStat 結算策略')).to_be_visible()
            check('PostStat strategy offered in run scope', await f.locator('.sc-agent-detail .sc-seg').count() >= 1)
            await f.locator('.sc-scope .sc-seg button', has_text='全域預設').click()
            await page.wait_for_timeout(800)
            await f.locator('.sc-table tbody tr').nth(4).click()
            check('PostStat strategy not editable in global scope', 'PostStat 結算策略只能逐場設定' in await f.locator('.sc-agent-detail').inner_text())

            # --- leave guard ------------------------------------------------------
            await f.locator('.sc-table tbody tr').nth(1).click()
            await f.locator('.sc-agent-detail select').first.select_option(json.dumps(['deepseek-official', 'deepseek-flash'], separators=(',', ':')))
            await f.locator('.sc-nav-item', has_text='記憶與摘要').click()
            await expect(f.locator('.sc-guard-card')).to_be_visible()
            check('leaving with unsaved changes asks first', True)
            await shot(page, 'new-05-unsaved-guard')
            await f.locator('.sc-guard-card button', has_text='捨棄').click()
            await expect(f.locator('.sc-section-head h2')).to_have_text('記憶與摘要')

            # --- new-Run chapter defaults ---------------------------------------
            await f.locator('.sc-scope .sc-seg button', has_text='新演出預設').click()
            await expect(f.locator('.sc-notice', has_text='只會用在之後新建立的演出')).to_be_visible()
            thr = f.locator('[data-sc-anchor="threshold"] input')
            await thr.fill('100000')
            buf = f.locator('[data-sc-anchor="buffer"] input')
            await buf.fill('9')
            await f.locator('[data-sc-anchor="detail"] .sc-seg button', has_text='精確').click()
            await shot(page, 'new-06-memory-defaults')
            await f.locator('.sc-savebar .primary').click()
            await page.wait_for_timeout(1000)
            before = get('/debug/run?id=' + run_id)['chapterSettings']
            check('existing Run keeps its own chapter settings after saving defaults', before['tokenThreshold'] == 16000 and before['bufferTurns'] == 6, json.dumps(before))
            created = get('/debug/new-run')
            after = get('/debug/run?id=' + created['runId'])['chapterSettings']
            check('new Run is seeded from the saved defaults (100000 / 9 / precise)', after['tokenThreshold'] == 100000 and after['bufferTurns'] == 9 and after['detail'] == 'precise', json.dumps(after))
            await thr.fill('3000')
            check('threshold below 4000 blocks save', await f.locator('.sc-savebar .primary').is_disabled())
            await f.locator('.sc-savebar .ghost', has_text='捨棄').click()

            # --- run chapter settings via the Host operation ledger -------------
            await f.locator('.sc-scope .sc-seg button', has_text='此演出').click()
            await expect(f.locator('.sc-progress-card')).to_be_visible()
            await shot(page, 'new-07-memory-run')
            await f.locator('[data-sc-anchor="threshold"] input').fill('24000')
            await f.locator('.sc-savebar .primary').click()
            await page.wait_for_timeout(2500)
            now = get('/debug/run?id=' + run_id)['chapterSettings']
            check('run chapter threshold saved through operationSubmit', now['tokenThreshold'] == 24000 and now['version'] == 1, json.dumps(now))

            # --- search ---------------------------------------------------------
            await f.locator('.sc-search').fill('門檻')
            await expect(f.locator('.sc-result').first).to_be_visible()
            await shot(page, 'new-08-search')
            await f.locator('.sc-result').first.click()
            await expect(f.locator('.sc-section-head h2')).to_have_text('記憶與摘要')
            check('search jumps to the threshold setting', True)

            # --- other sections render without errors ---------------------------
            for key in ['一般', '外觀', '寫作規則', '記憶檢索服務', '狀態面板', '備份與匯入', '通知', '診斷', '關於']:
                await f.locator('.sc-nav-item', has_text=key).click()
                await page.wait_for_timeout(700)
                txt = await f.locator('.sc-section-body').inner_text()
                check(f'section 「{key}」 renders', '暫時無法讀取' not in txt and 'null' not in txt, txt[:200])
                await shot(page, 'new-09-section-' + key)

            # --- appearance: dark mode honours the shared SCEAN preference -----
            await f.locator('.sc-nav-item', has_text='外觀').click()
            await f.locator('[data-sc-anchor="theme"] .sc-seg button', has_text='深色・森林綠').click()
            await page.wait_for_timeout(800)
            mode = await f.locator('html').get_attribute('data-mode')
            check('choosing a dark base switches the stage to dark', mode == 'dark', str(mode))
            await shot(page, 'new-10-settings-dark')
            await f.locator('.sc-nav-item', has_text='Agent 中心').click()
            await page.wait_for_timeout(900)
            await shot(page, 'new-11-agents-dark')
            await f.locator('.sc-nav-item', has_text='外觀').click()
            await f.locator('[data-sc-anchor="theme"] .sc-seg button', has_text='淺色').click()
            await page.wait_for_timeout(500)

            # --- close returns to the same reading position ---------------------
            await f.locator('.sc-back').click()
            await expect(layer).to_be_hidden()
            check('back button returns to the reader', await f.locator('.reader-bar').is_visible())

            # --- reader menu groups ------------------------------------------------
            await f.locator('.more').click()
            menu = await f.locator('.menu').inner_text()
            check('reader ⋯ menu is grouped and has no legacy workshop entry', '查看' in menu and '這場演出' in menu and '進階工坊' not in menu and 'Agent 與結算設定' not in menu, menu[:300])
            await shot(page, 'new-12-reader-menu')
            await page.keyboard.press('Escape')

            # --- narrow (phone width, simulated) --------------------------------
            await page.set_viewport_size({'width': 400, 'height': 860})
            await page.wait_for_timeout(600)
            await shot(page, 'new-13-reader-narrow')
            await f.locator('.more').click()
            await f.locator('.menu-row', has_text='所有設定').click()
            await expect(f.locator('.sc-nav')).to_be_visible()
            check('phone width opens the settings list first', await f.locator('.sc-main').is_hidden())
            await shot(page, 'new-14-settings-narrow-list')
            await f.locator('.sc-nav-item', has_text='Agent 中心').click()
            await expect(f.locator('.sc-table')).to_be_visible()
            overflow = await f.locator('.sc-main').evaluate('el => el.scrollWidth - el.clientWidth')
            check('phone width: Agent center has no horizontal overflow', overflow <= 1, str(overflow))
            await shot(page, 'new-15-agents-narrow')
            await f.locator('.sc-table tbody tr').nth(3).click()
            await page.wait_for_timeout(500)
            await shot(page, 'new-16-agent-detail-narrow')
            await f.locator('.sc-mobile-back').click()
            await f.locator('.sc-nav-item', has_text='記憶與摘要').click()
            await page.wait_for_timeout(800)
            overflow = await f.locator('.sc-main').evaluate('el => el.scrollWidth - el.clientWidth')
            check('phone width: memory section has no horizontal overflow', overflow <= 1, str(overflow))
            await shot(page, 'new-17-memory-narrow')

            # --- reload persistence ----------------------------------------------
            await page.set_viewport_size({'width': 1440, 'height': 900})
            await page.reload()
            await expect(f.locator('.reader-bar')).to_be_visible(timeout=15000)
            await f.locator('button.settings-btn').click()
            await f.locator('.sc-scope .sc-seg button', has_text='全域預設').click()
            await page.wait_for_timeout(900)
            txt = await f.locator('.sc-table').inner_text()
            check('after reload the global Writer still shows qwen3 (persisted)', 'qwen/qwen3-235b' in txt)
            await f.locator('.sc-nav-item', has_text='記憶與摘要').click()
            await f.locator('.sc-scope .sc-seg button', has_text='新演出預設').click()
            await page.wait_for_timeout(700)
            check('after reload the new-Run threshold still reads 100000', await f.locator('[data-sc-anchor="threshold"] input').input_value() == '100000')

            # Work-specific route is authoritative even when the Agent representative differs.
            await f.locator('.sc-nav-item', has_text='Agent 中心').click()
            await f.locator('.sc-table tbody tr', has_text='Summary').click()
            summary_route = get('/debug/routes')[run_id]['chapter_summary']
            summary_line = f.locator('[data-sc-work-route="chapter_summary"]')
            await expect(summary_line).to_be_visible()
            check('chapter Summary shows the actual separate Host route', summary_route['requested']['model'] in await summary_line.inner_text() and summary_route['selectionSource']=='global_work')
            await f.locator('.sc-nav-item', has_text='記憶檢索服務').click()
            captured = []
            fixture_key = 'SYNTHETIC_UX_KEY_CLEARANCE_ONLY'
            async def reject_synthetic_save(route):
                req = route.request.post_data_json
                if req['action'] != 'chapterProviderSave':
                    return await route.continue_()
                captured.append(bool(req['payload'].get('sealedKeys')) and fixture_key not in json.dumps(req))
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok':False,'error':{'code':'VERSION_CONFLICT','message':'Synthetic conflict'}}))
            await page.route('**/rpc', reject_synthetic_save)
            secret_input=f.locator('input[aria-label="向量服務金鑰"]')
            await secret_input.fill(fixture_key)
            await f.locator('.sc-savebar .primary').click()
            await expect(secret_input).to_have_value('')
            for _ in range(40):
                if captured: break
                await page.wait_for_timeout(100)
            check('failed credential save sends sealed data only and clears the password element', captured==[True] and await secret_input.input_value()=='')
            await page.unroute('**/rpc', reject_synthetic_save)

            check('no page errors', not errors, '; '.join(errors[:3]))
            await browser.close()
    finally:
        proc.terminate()
    ok = all(r['ok'] for r in results)
    print(json.dumps({'passed': sum(r['ok'] for r in results), 'failed': sum(not r['ok'] for r in results)}))
    out = os.path.join(ROOT, '.test-data', 'ux-settings-ui-result.json')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf8') as fh:
        json.dump(results, fh, ensure_ascii=False, indent=1)
    sys.exit(0 if ok else 1)

asyncio.run(main())
