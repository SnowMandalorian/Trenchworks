"""Offline renderer regression for named Table placements. Run against dist/ or --zip."""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from offline_renderer import files, ORIGIN, upload
from workflow import box


def verify(ctx, args):
    static = files(args.zip)
    faults = []

    def serve(route):
        if route.request.url in static and route.request.method == 'GET':
            return route.fulfill(status=200, **static[route.request.url])
        faults.append('Unexpected request: ' + route.request.url)
        route.abort()

    ctx.route('**/*', serve)
    page = ctx.new_page()
    page.on('pageerror', lambda error: faults.append(str(error)))
    page.set_default_timeout(15000)
    page.goto(ORIGIN + 'index.html')
    expect(page.locator('#stl')).to_be_enabled()
    source = 'Broken arch corner (left).stl'
    upload(page, source, box())
    page.get_by_role('button', name='Place on Table').click()
    for _ in range(7):
        page.locator('#duplicate').click()

    cards = page.locator('#pieces button')
    visible = page.locator('#pieces button:visible')
    selection = page.locator('#selection')
    search = page.locator('.scene-filter')
    rename = page.locator('.scene-controls button')
    editor = page.get_by_role('textbox', name='Piece name')
    expect(cards).to_have_count(8)
    expect(cards.last).to_have_attribute('aria-pressed', 'true')
    ids = cards.evaluate_all('(cards) => cards.map(c => c.dataset.pieceId)')
    assert len(set(ids)) == 8 and all(ids)
    cards.last.press('Home')
    expect(cards.first).to_be_focused()
    cards.first.press('F2')
    expect(editor).to_be_focused()
    expect(cards.first).to_have_attribute('aria-pressed', 'true')
    editor.fill('   West\u202e nave <i>1</i>   ')
    editor.press('Enter')
    label = 'West nave <i>1</i>'
    expect(selection).to_have_text(label)
    expect(cards.first).to_be_focused()
    expect(cards.first.locator('i')).to_have_count(0)
    expect(cards.first.locator('.scene-meta')).to_have_text(source)
    expect(cards.nth(1).locator('.scene-title')).to_have_text('2. ' + source)
    expect(page.locator('.asset')).to_have_count(1)
    expect(page.locator('.asset')).to_contain_text(source)
    page.locator('#undo').click()
    expect(selection).to_have_text(source)
    page.locator('#redo').click()
    expect(selection).to_have_text(label)
    rename.click()
    editor.fill('Do not save')
    editor.press('Escape')
    expect(selection).to_have_text(label)
    cards.first.press('ArrowRight')
    expect(cards.nth(1)).to_be_focused()
    cards.nth(1).press('Enter')
    expect(selection).to_have_text(source)
    expect(page.locator('#other')).to_contain_text(label)
    search.fill('no such model')
    expect(visible).to_have_count(0)
    expect(rename).to_be_disabled()
    search.fill('arch WEST')
    expect(visible).to_have_count(1)
    search.press('Enter')
    expect(selection).to_have_text(label)
    expect(cards.first).to_be_focused()
    search.fill('no match')
    search.press('Escape')
    expect(visible).to_have_count(8)
    cards.first.press('End')
    expect(cards.last).to_be_focused()
    cards.last.dblclick()
    expect(editor).to_be_focused()
    editor.fill('East nave')
    page.get_by_role('button', name='Save name').click()
    expect(selection).to_have_text('East nave')
    expect(page.locator('#save')).to_contain_text('Saved')
    page.reload()
    expect(cards).to_have_count(8)
    assert ids == cards.evaluate_all('(cards) => cards.map(c => c.dataset.pieceId)')
    expect(cards.first.locator('.scene-title')).to_have_text('1. ' + label)
    expect(cards.last.locator('.scene-title')).to_have_text('8. East nave')
    cards.first.click()
    rename.click()
    editor.fill('')
    editor.press('Enter')
    expect(selection).to_have_text(source)
    expect(cards.last.locator('.scene-title')).to_have_text('8. East nave')
    expect(page.locator('.asset')).to_have_count(1)
    expect(page.locator('.asset')).to_contain_text(source)
    for width, height in [(1366, 768), (1920, 1080), (1440, 900)]:
        page.set_viewport_size({'width': width, 'height': height})
        bounds = page.locator('#pieces').bounding_box()
        assert bounds['y'] + bounds['height'] <= height + 1, (width, height, bounds)
        assert page.locator('#table').bounding_box()['height'] >= 350
        assert page.locator('#pieces').evaluate('(el) => el.scrollWidth <= el.clientWidth')
    if args.out:
        page.screenshot(path=args.out, full_page=True)
    assert not faults, faults
    print('Passed: 8 distinct placements, keyboard selection, naming, escaping, cancel, '
          'undo/redo, responsive search, join label, saved reload, blank reset, original Shelf.')


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--zip', type=Path)
    cli.add_argument('--chromium', required=True)
    cli.add_argument('--out', type=Path)
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, headless=True, args=[
            '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
            '--host-resolver-rules=MAP * ~NOTFOUND'])
        try:
            verify(browser.new_context(service_workers='block', viewport={'width': 1440, 'height': 900}), args)
        finally:
            browser.close()
