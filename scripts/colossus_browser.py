"""Production smoke on Windows with Chrome. Uses a fresh profile and repository controls."""
import hashlib
import json
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
import colossus as app


def run(browser, url, folder):
    source = app.ROOT/"examples/iron-foundry/ruin-and-pier.stl"
    other = source.with_name("foundry-strict.stl")
    context = browser.new_context(viewport={"width":1440,"height":1024})
    page = context.new_page()
    page.goto(url+"/src/foundry/index.html")
    page.get_by_label("Dense STL file").set_input_files(source)
    with context.expect_page() as tab:
        page.get_by_text("Place original in Field Studio").click()
    studio=tab.value
    status=studio.locator("output")
    expect(status).to_contain_text("Source verified")
    picker=studio.locator(".picker input")

    def click(name):
        studio.get_by_role("button",name=name,exact=True).click()

    def download(label):
        with studio.expect_download(timeout=15000) as pending:
            click(label)
        f=folder/pending.value.suggested_filename
        pending.value.save_as(f)
        return f

    click("Duplicate")
    click("Select all")
    click("Group")
    click("Rotate 90°")
    click("Ungroup")
    studio.locator(".list button").first.click()
    click("Mirror X")
    picker.set_input_files(other)
    expect(status).to_contain_text("Source verified")
    layout=download("Save layout")
    studio.reload()
    picker.set_input_files(layout)
    expect(status).to_contain_text("Missing original")
    picker.set_input_files([source,other])
    expect(status).to_contain_text("Reopened 3 placements")
    click("Undo")
    expect(studio.locator("fieldset > h2").first).to_contain_text("2 placements")
    studio.locator(".list button").first.click()
    studio.get_by_label("I have permission").check()
    studio.get_by_label("Export intent").select_option("strict")
    click("Bake one STL")
    expect(status).to_contain_text("Strict export blocked")
    studio.get_by_label("Export intent").select_option("review")
    studio.locator("select[name=operation]").select_option("component")
    click("Process and export")
    click("Cancel")
    expect(status).to_contain_text("Cancelled")
    studio.wait_for_timeout(650)
    result=download("Process and export")
    receipt=json.loads(download("Save last bake receipt").read_text())
    assert receipt["topologyChecked"] and receipt["components"]==2
    assert receipt["output"]["sha256"]==hashlib.sha256(result.read_bytes()).hexdigest()
    assert receipt["source"]["sha256"]==hashlib.sha256(source.read_bytes()).hexdigest()
    click("Place edited copy")
    expect(studio.locator("fieldset > h2").first).to_contain_text("3 placements")
    page.goto(url+"/src/field/index.html")
    page.locator('input[accept=".stl"]').first.set_input_files(other)
    with context.expect_page() as tab:
        page.get_by_text("Place original in Field Studio").click()
    expect(tab.value.locator("output")).to_contain_text("Source verified")
    print(browser.version,"Passed transfer, grouping, relink, undo, cancel/retry, extraction and retained original")
    context.close()


if __name__=="__main__":
    with app.LocalServer(("127.0.0.1",0),app.Preview) as server, tempfile.TemporaryDirectory() as td:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader"])
                run(browser,"http://127.0.0.1:"+str(server.server_port),Path(td))
                browser.close()
        finally:
            server.shutdown()
