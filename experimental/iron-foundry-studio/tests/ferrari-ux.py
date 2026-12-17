"""Offline Playwright smoke test after a Studio build. No owner assets required."""
import argparse
from playwright.sync_api import sync_playwright, expect
from workflow import tray_control
from offline_renderer import files, ORIGIN
from surface_placement import fixture

def run(chromium):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=chromium,
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width':1366,'height':768})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        entries = files(None)
        def serve(route):
            info = entries.get(route.request.url)
            if info and route.request.method == 'GET':
                route.fulfill(status=200, **info)
            else:
                route.abort()
        page.route('**/*', serve)
        page.goto(ORIGIN + 'index.html')
        loc = page.locator
        expect(loc('#stl')).to_be_enabled()
        def add(name, data):
            page.set_input_files('#stl', {'name':name, 'mimeType':'model/stl', 'buffer':data})
            loc('.asset').filter(has_text=name).get_by_role('button',name='Place on Table').click()
        def value(field, n):
            tray_control(loc, '#'+field, 'exact-placement').fill(str(n))
            loc('#' + field).press('Tab')
        panel = loc('.ferrari-ux-seat')
        action = panel.locator('button')
        expect(panel).to_be_hidden()
        add('Plinth.stl', fixture(8,8,.4))
        add('Offset.stl', fixture(1,1,1,-3))
        value('x', 4)
        value('z', 7)
        expect(panel).to_contain_text('4 mm above table')
        expect(panel).to_contain_text('may be in the way')
        expect(action).to_be_hidden()
        value('x', 150)
        expect(action).to_have_text('Drop to table')
        action.click()
        expect(loc('#z')).to_have_value('3')
        expect(panel).to_contain_text('Base on table')
        loc('#undo').click()
        expect(loc('#z')).to_have_value('7')
        loc('#redo').click()
        expect(loc('#z')).to_have_value('3')
        value('z', -1)
        expect(action).to_have_text('Lift to table')
        action.press('Enter')
        expect(loc('#z')).to_have_value('3')
        expect(loc('#save')).to_have_text('Saved on this device')
        page.reload()
        loc('#pieces button').last.click()
        expect(panel).to_contain_text('Base on table')
        expect(loc('#x')).to_have_value('150')
        add('Long.stl', fixture(25,1,1))
        expect(panel).to_contain_text('X over 256 mm')
        assert not errors, errors
        print('PASS: stack protected, drop, undo/redo, keyboard lift, reload, oversize notice')
        browser.close()

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium', required=True)
    run(parser.parse_args().chromium)
