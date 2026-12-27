"""Prueba móvil de BARRA en Chrome con HTTPS local y proveedor ficticio."""
import base64
import hashlib
import os
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import parse_qs, urlparse, urlencode
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]


@contextmanager
def fixture():
    with tempfile.TemporaryDirectory() as tmp:
        key, cert = Path(tmp) / "fixture.key", Path(tmp) / "fixture.crt"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-subj", "/CN=127.0.0.1", "-keyout", key, "-out", cert],
                       check=True, stderr=subprocess.DEVNULL)
        # Confiar sólo en la clave efímera del fixture, incluido el service worker.
        public = subprocess.check_output(["openssl", "x509", "-in", cert, "-pubkey", "-noout"])
        der = subprocess.check_output(["openssl", "pkey", "-pubin", "-outform", "der"], input=public)
        fingerprint = base64.b64encode(hashlib.sha256(der).digest()).decode()
        with subprocess.Popen(["node", Path(__file__).with_name("hevy-fixture.mjs"), key, cert],
                              stdout=subprocess.PIPE, text=True) as server:
            try:
                origin = server.stdout.readline().strip()
                assert origin.startswith("https://127.0.0.1:")
                yield origin, fingerprint
            finally:
                server.terminate()


def choose(page, index="0"):
    for menu, value in [("workout", "0"), ("exercise", "0"), ("set", index)]:
        page.select_option("#hevy-" + menu, value)


def language(page, code):
    page.click("#openSettings")
    page.select_option("#language", code)
    page.click("#closeSettings")
    expect(page.locator("html")).to_have_attribute("lang", code)
    expect(page.locator("#language")).to_have_attribute("aria-label", "Language" if code == "en" else "Idioma")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def check_reps(page):
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    expect(page.locator("#hevy-confirmed")).to_have_text("2")
    expect(page.locator("#hevy-doubtful")).to_have_text("0")
    expect(page.locator("#saveSet")).to_be_disabled()
    values = page.evaluate("reps.map(r=>r.mean)")
    assert abs(values[0] - .5) < .04 and abs(values[1] - 1/3) < .04, values
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.click("#openSettings")
    if not page.is_checked("#advanced"):
        expect(page.locator("#ghost")).to_be_hidden()
        expect(page.locator("#coach")).to_be_hidden()
        expect(page.locator("#sticking")).to_be_hidden()
        page.check("#advanced")
    page.click("#closeSettings")
    expect(page.locator("#ghost-current")).to_have_value("Rep 2")
    expect(page.locator("#ghost-reference")).to_have_value("Rep 1")
    expect(page.locator("#ghost .insight-note")).to_contain_text("+0,30 s")
    page.click("#ghost-play")
    expect(page.locator("#ghost-hide")).to_be_visible()
    expect(page.locator("#interval")).to_contain_text("Tramo 2")
    page.click("#ghost-hide")
    expect(page.locator("#sticking button")).to_have_count(0)
    page.click("#coachPreview")
    expect(page.locator("#coachDownload")).to_be_enabled()
    with page.expect_download() as card:
        page.click("#coachDownload")
    assert card.value.path().read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    # Sin carga, potencia, volumen ni intensidad en el CSV de un vínculo.
    for row in page.evaluate("exportData().slice(1)"):
        assert all(row.split(';')[i] == '' for i in (2, 8, 17, 19)), row
    page.locator("#bars .speed").first.click()
    expect(page.locator("#interval")).to_contain_text("Tramo 1")
    page.click("#breakdown > summary")
    page.locator("#rows tr").first.click()
    page.click("#aNext")
    expect(page.locator("#ghost")).to_be_hidden()
    expect(page.locator("#coachCard")).to_be_hidden()
    expect(page.locator("#hevy-doubtful")).to_have_text("1")
    expect(page.locator("#hevy-confirmed")).to_have_text("1")
    expect(page.locator("#linkedComparison")).to_contain_text("1 confirmada · 1 dudosa", timeout=1500)
    # Cambiar de idioma durante una corrección no debe perder la revisión.
    state = "() => JSON.stringify([marks, all, selected, scale, v.currentSrc, $('kg').value, $('hevy-set').value])"
    before = page.evaluate(state)
    language(page, "en")
    expect(page.locator("#reason")).to_contain_text("Manual edit")
    expect(page.locator("#include")).to_have_text("Confirm")
    expect(page.locator("#hevy-confirmed")).to_have_text("1")
    expect(page.locator("#hevy-doubtful")).to_have_text("1")
    expect(page.locator("#hevy-description")).to_contain_text("Set ")
    expect(page.locator("#linkedComparison")).to_contain_text("1 confirmed · 1 uncertain")
    assert page.evaluate("exportData()[0]").startswith("Lift;Angle;")
    assert page.evaluate(state) == before
    language(page, "es")
    assert page.evaluate(state) == before
    page.click("#include")
    expect(page.locator("#hevy-confirmed")).to_have_text("2")
    expect(page.locator("#linkedComparison")).to_contain_text("2 confirmadas")
    expect(page.locator("#linkedComparison")).not_to_contain_text("0 dudosas")
    assert page.evaluate("$('linkedComparison').classList.contains('hot') === (linkedSet.reps !== reps.length)")
    page.click("#restore")


def check_layout(page, origin):
    def primary():
        return page.locator("main button:visible").evaluate_all("""buttons => buttons
            .filter(b => getComputedStyle(b).backgroundColor === 'rgb(194, 250, 81)')
            .map(b => b.id)""")

    page.goto(origin + "/?lang=en")
    assert primary() == ["pickVideo"]
    assert page.evaluate("BARRA_I18N.profileDate('23/04/2024')") == "Apr 23, 2024"
    page.click("#hevy-panel > summary")
    assert primary() == ["hevy-connect"]
    page.goto(origin + "/?demo=bench&lang=en")
    page.select_option("#hevy-set", "1")
    assert primary() == ["hevy-video"]
    page.click("#hevy-video")
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    expect(page.locator("#saved")).to_contain_text("CSV excludes")
    assert not page.locator("#linkedComparison").evaluate("el => el.classList.contains('hot')")
    assert not primary()
    first = page.locator("#bars button").first
    background = "el => getComputedStyle(el).backgroundColor"
    idle = first.evaluate(background)
    first.focus()
    page.keyboard.press("Tab")
    page.keyboard.press("Shift+Tab")
    expect(first).to_be_focused()
    assert first.evaluate(background) != idle
    for width in (320, 390, 1280):
        page.set_viewport_size({"width": width, "height": 844})
        bounds = "el => [el.getBoundingClientRect().left, el.getBoundingClientRect().right]"
        edges = page.locator("nav").evaluate(bounds)
        assert page.locator("main").evaluate(bounds) == edges
        assert page.locator("#resultsPage").evaluate(bounds) == edges
        for col, cell in [(2, "b:last-of-type"), (3, "span")]:
            header = page.locator(f".repHead span:nth-child({col})").evaluate(bounds)
            assert abs(header[1] - first.locator(cell).evaluate(bounds)[1]) < 1
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.click("#openSettings")
        assert page.locator("#settings").evaluate(bounds) == edges
        page.click("#closeSettings")
    page.set_viewport_size({"width": 390, "height": 844})
    language(page, "es")
    assert "abr" in page.evaluate("BARRA_I18N.profileDate('23/04/2024')")
    assert "," in page.locator("#time").inner_text()
    print("Acción principal, fechas, foco y alineación a 320, 390 y 1280 px OK")


def check_simple_view(page, origin):
    page.goto(origin + "/?lang=es")
    expect(page.locator("#demo")).to_be_visible()
    expect(page.locator("#demo")).to_have_accessible_name("Analizar ejemplo")
    expect(page.locator("#views")).to_be_hidden()
    expect(page.locator("#pwa-backup")).to_be_hidden()
    expect(page.locator("#advanced")).not_to_be_checked()
    # Hit the empty right edge, then the far left. The panel must stay in place.
    header = page.locator("#hevy-panel > summary")
    top = header.bounding_box()["y"]
    expect(page.locator("#hevy-badge")).to_be_empty()
    header.tap(position={"x": header.bounding_box()["width"] - 2, "y": 6})
    expect(page.locator("#hevy-connect")).to_be_visible()
    expect(page.locator("#hevy-notice")).to_have_attribute("href", "./privacy.html")
    expect(page.locator("#hevy-notice")).to_contain_text("Solo lectura")
    expect(page.locator("#hevy-panel p:visible")).to_have_count(0)
    assert abs(header.bounding_box()["y"] - top) < 1
    header.tap(position={"x": 2, "y": 6})
    expect(page.locator("#hevy-connect")).to_be_hidden()
    page.click("#openSettings")
    expect(page.locator("dialog[open]")).to_have_count(0)
    with page.expect_file_chooser():
        page.click("#restoreBackup")
    page.keyboard.press("Escape")
    expect(page.locator("#settings")).to_be_hidden()
    page.click("#demo")
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    expect(page.locator("#stats > div")).to_have_count(3)
    expect(page.locator("#bars button")).to_have_count(2)
    expect(page.locator("#goalKey")).to_be_hidden()
    expect(page.locator("#summary")).to_be_empty()
    expect(page.locator("#bars em")).to_have_count(0)
    expect(page.locator("#chart")).to_be_hidden()
    expect(page.locator("#coach")).to_be_hidden()
    assert page.locator("#out").bounding_box()["y"] < 30
    page.locator("#bars button").last.tap(position={"x": 2, "y": 8})
    expect(page.locator("#interval")).to_contain_text("Tramo 2")
    page.click("#closeRep")
    page.click("#edit")
    expect(page.locator("#goal")).to_be_visible()
    expect(page.locator("#goal")).to_have_value("")
    expect(page.locator("#limit")).to_have_value("")
    assert page.evaluate("metrics(reps, {kg:null, rm:100}).volume === null")
    assert page.evaluate("metrics(reps, {kg:null, rm:100}).intensity === null")
    page.locator("#targets button").first.click()
    expect(page.locator("#targets button").first).to_have_attribute("aria-pressed", "true")
    # Editing other profiles must not replace the loaded squat or its targets.
    selector = page.locator("#targetLift")
    expect(selector).to_have_value("Sentadilla")
    expect(selector.locator("option")).to_have_text(["Sentadilla", "Banca", "Peso muerto"])
    active = page.evaluate("() => [v.currentSrc, lift, rearView, configValues(), exportData()]")
    selector.select_option("Banca")
    expect(page.locator("#goal")).to_have_value("")
    page.fill("#goal", "0.48")
    page.fill("#limit", "15")
    page.fill("#rm", "140")
    selector.select_option("Sentadilla")
    expect(page.locator("#goal")).to_have_value("0.32")
    selector.select_option("Peso muerto")
    expect(page.locator("#limit")).to_have_value("")
    expect(page.locator("#rm")).to_have_value("")
    page.fill("#goal", "0.36")
    page.select_option("#language", "en")
    expect(selector).to_have_accessible_name("Lift")
    expect(selector.locator("option")).to_have_text(["Squat", "Bench press", "Deadlift"])
    expect(selector.locator("option:checked")).to_have_text("Deadlift")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.select_option("#language", "es")
    assert page.evaluate("() => [v.currentSrc, lift, rearView, configValues(), exportData()]") == active
    page.check("#advanced")
    page.click("#closeSettings")
    expect(page.locator("#coachPreview")).to_be_visible()
    expect(page.locator("#goalKey")).to_be_visible()
    expect(page.locator("#bars em")).to_have_count(2)
    assert page.evaluate("() => [v.currentSrc, lift, rearView, configValues(), exportData()]") == active
    page.click("#openSettings")
    page.uncheck("#advanced")
    page.click("#closeSettings")
    expect(page.locator("#coach")).to_be_hidden()
    expect(page.locator("#ghost")).to_be_hidden()
    page.click("#breakdown > summary")
    expect(page.locator("#chart")).to_be_visible()
    assert page.evaluate("$('chart').width > 0")
    region = page.get_by_role("region", name="Datos por repetición")
    assert region.evaluate("el => el.scrollWidth <= el.clientWidth")
    expect(region.locator("#rows td[data-label]").first).to_have_attribute("data-label", "Media m/s")
    expect(region.locator("#rows tr").first.locator("button").last).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.click("#methods > summary")
    expect(page.locator("#methods small")).to_be_visible()
    page.locator("#rows .replay").first.press("Enter")
    expect(page.locator("#interval")).to_contain_text("Tramo 1")
    page.click("#reset")
    expect(page.locator("#tabs .sel")).to_be_focused()
    expect(page.locator("#drop")).to_be_visible()
    expect(page.locator("#out")).to_be_hidden()
    expect(page.locator("#newSession")).to_be_visible()
    page.reload()
    page.locator("#tabs button").nth(1).click()
    page.click("#openSettings")
    page.click("#config > summary")
    expect(selector).to_have_value("Banca")
    expect(page.locator("#goal")).to_have_value("0.48")
    expect(page.locator("#limit")).to_have_value("15")
    expect(page.locator("#rm")).to_have_value("140")
    selector.select_option("Sentadilla")
    expect(page.locator("#goal")).to_have_value("0.32")
    selector.select_option("Peso muerto")
    expect(page.locator("#goal")).to_have_value("0.36")
    page.keyboard.press("Escape")
    expect(page.locator("#tabs .sel")).to_have_text("Banca")
    expect(page.locator("#goal")).to_have_value("0.48")
    page.get_by_role("button", name="Sentadilla", exact=True).click()
    page.set_input_files("#file", ROOT / "barra-vbt/demo.mp4")
    page.click("#rear")
    page.click("#openSettings")
    expect(selector).to_have_value("Sentadilla")
    expect(page.locator("#goal")).to_have_value("0.32")
    page.fill("#goal", "0.52")
    page.fill("#limit", "18")
    page.fill("#rm", "230")
    page.click("#closeSettings")
    page.click("#side")
    page.click("#openSettings")
    expect(page.locator("#goal")).to_have_value("0.52")
    expect(page.locator("#limit")).to_have_value("18")
    expect(page.locator("#rm")).to_have_value("230")
    page.click("#closeSettings")
    page.click("#reset")
    print("Vista simple, objetivos y análisis avanzado opcional OK")


def check_oauth_preserves_work(page, origin):
    outcome = ""

    def authorize(route):
        params = parse_qs(urlparse(route.request.url).query)
        if outcome == "closed":
            route.fulfill(body="Hevy")
            return
        result = urlencode({"state": params["state"][0], **callback_params[outcome]})
        route.fulfill(status=302, headers={"Location": origin + "/api/hevy/callback?" + result})

    callback_params = {
        "denied": {"error": "access_denied"},
        "error": {"error": "server_error"},
        "connected": {"code": "fixture-code"},
    }
    pattern = "https://hevy.com/oauth/authorize**"
    page.context.route(pattern, authorize)
    page.goto(origin + "/?lang=es")
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.set_input_files("#file", ROOT / "barra-vbt/demo.mp4")
    screen = page.locator("#screen")
    expect(screen).to_be_visible()
    size = screen.bounding_box()
    expect(page.locator("#clear")).to_have_text("Marcar a mano")
    expect(page.locator("#run")).to_be_enabled()
    assert page.evaluate("Math.abs(center()[2]-90)<=2")
    page.click("#clear")
    expect(page.locator("#run")).to_be_disabled()
    start = page.locator("#run").bounding_box()["y"]
    for y in (16, 196):
        screen.tap(position={"x": size["width"]/2, "y": y*size["height"]/480})
        assert abs(screen.bounding_box()["y"] - size["y"]) < 1
        assert abs(page.locator("#run").bounding_box()["y"] - start) < 1
    page.fill("#diam", "44")
    page.fill("#kg", "150")
    expect(page.locator("#timing")).to_be_hidden()
    page.click("#trimming > summary")
    expect(page.locator("#timing")).to_be_visible()
    page.click("#trimming > summary")
    page.click("#run")
    expect(page.locator("#progress")).to_be_visible()
    expect(page.locator("#progressLabel")).to_have_text("Analizando")
    expect(page.locator("#activeLift")).to_have_text("Sentadilla · 150 kg")
    expect(page.locator("#activeAngle")).to_contain_text("44 cm")
    for item in ("#fileName", "#reset", "#side", "#msg", "#clear", "#seek", "#measure"):
        expect(page.locator(item)).to_be_hidden()
    expect(page.locator("#stop")).to_be_enabled()
    assert abs(screen.bounding_box()["y"] - size["y"]) < 1
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    expect(page.locator("#progress")).to_be_hidden()
    expect(page.locator("#seek")).to_be_enabled()
    with page.expect_download():
        page.evaluate("$('csv').click()")
    assert not page.evaluate("unsaved")
    state = "() => [v.currentSrc, marks, points, all, configValues(), $('diam').value, exportData()]"
    before = page.evaluate(state)
    for selector in ("#fileName", "#diam", "#clear", "#views", "#setDestination"):
        expect(page.locator(selector)).to_be_hidden()
    expect(page.locator("#msg")).to_be_empty()
    expect(page.locator("#effort #kg")).to_have_value("150")
    assert page.locator("#bars button span").last.inner_text() == page.locator("#stats b").last.inner_text()
    expect(page.locator("#goalKey")).to_contain_text("0,52 m/s (0 de 2)")
    expect(page.locator("#summary strong")).to_contain_text("18 %")
    expect(page.locator("#saveSet")).to_be_in_viewport(ratio=1)
    expect(page.locator("#saveSet")).to_be_visible()
    page.click("#adjustVideo")
    expect(page.locator("#diam")).to_be_visible()
    expect(page.locator("#views")).to_be_visible()
    expect(page.locator("#clear")).to_be_visible()
    page.click("#adjustVideo")
    assert page.evaluate(state) == before
    page.click("#hevy-panel > summary")
    for outcome, notice in [
        ("closed", "todavía no está confirmada"),
        ("denied", "Cancelaste la autorización"),
        ("error", "Falló la autorización"),
        ("connected", "Conexión lista"),
    ]:
        page.click("#hevy-connect")
        expect(page.locator("#hevy-authorize")).to_be_visible()
        if outcome == "connected":
            # La nueva versión se activa en otra pestaña durante la autorización.
            page.evaluate("navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))")
        with page.context.expect_page() as opened:
            page.click("#hevy-authorize")
        authorization = opened.value
        if outcome == "closed":
            authorization.close()
            page.click("#hevy-verify")
        else:
            expect(authorization.locator("#hevy-return")).to_be_visible()
            expect(authorization.locator("#hevy-status")).to_contain_text(notice)
            authorization.close()
        expect(page.locator("#hevy-status")).to_contain_text(notice)
        if outcome == "connected":
            # Cuando la pestaña original vuelve a estar visible ya recibió el
            # resultado de OAuth. La recarga pendiente tiene que seguir en espera.
            assert not page.evaluate("hevyPanel.isAuthorizing()")
            assert page.evaluate("BARRA_UNSAVED_WORK()")
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        if outcome == "closed":
            page.click("#hevy-cancel")
        assert page.url == origin + "/?lang=es"
        assert page.evaluate(state) == before
        expect(page.locator("#out")).to_be_visible()
    page.click("#hevy-load")
    choose(page)
    expect(page.locator("#hevy-confirmed")).to_have_text("2")
    page.click("#hevy-disconnect")
    expect(page.locator("#hevy-status")).to_contain_text("desconectado")
    assert page.evaluate(state) == before
    page.context.unroute(pattern, authorize)
    print("OAuth en otra pestaña conserva video, calibración y resultados ante éxito, rechazo, error o cierre")


def check_link(page, origin):
    # Interceptar el salto al proveedor y volver al callback HTTP real de BARRA.
    def authorize(route):
        params = parse_qs(urlparse(route.request.url).query)
        assert params["scope"] == ["read-workout"]
        assert params["code_challenge_method"] == ["S256"]
        callback = origin + "/api/hevy/callback"
        assert params["redirect_uri"] == [callback]
        result = urlencode({"state": params["state"][0], "code": "fixture-code"})
        route.fulfill(status=302, headers={"Location": callback + "?" + result})

    page.route("https://hevy.com/oauth/authorize**", authorize)
    page.goto(origin)
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.click("#hevy-panel > summary")
    page.click("#hevy-connect")
    expect(page.locator("#hevy-load")).to_be_visible()
    # Pause just the fixture response and compare actual layout before/after.
    page.evaluate("""() => {
        const original = window.fetch
        window.fetch = async (...args) => {
            if (String(args[0]).includes('workouts?page=')) {
                window.fetch = original
                await new Promise(resolve => { window.resumeWorkouts = resolve })
            }
            return original(...args)
        }
    }""")
    page.click("#hevy-load")
    skeleton = page.locator("#hevy-skeleton")
    expect(skeleton).to_be_visible()
    expect(page.locator("#hevy-fields")).to_be_hidden()
    placeholder = skeleton.bounding_box()
    page.evaluate("window.resumeWorkouts()")
    expect(skeleton).to_be_hidden()
    fields = page.locator("#hevy-fields")
    expect(fields).to_be_visible()
    assert all(abs(fields.bounding_box()[key] - value) < 1 for key, value in placeholder.items())
    assert page.url == origin + "/"
    page.select_option("#hevy-workout", "1")
    expect(page.locator("#hevy-exercise")).to_be_disabled()
    expect(page.locator("#hevy-empty")).to_contain_text("No encontramos series compatibles")
    page.select_option("#hevy-workout", "0")
    expect(page.locator("#hevy-exercise option")).to_have_count(3)
    for i, lift, kg, recorded, video, center_y in [
        ("0", "Sentadilla", "162.5", "2", "demo.mp4", 106),
        ("1", "Peso muerto", "205", "1", "deadlift-demo.mp4", 360),
    ]:
        page.select_option("#hevy-exercise", i)
        expect(page.locator("#hevy-set")).to_have_value("")
        page.select_option("#hevy-set", "0")
        expect(page.locator("#tabs .sel")).to_have_text(lift)
        expect(page.locator("#hevy-recorded")).to_have_text(recorded)
        expect(page.locator("#hevy-confirmed")).to_have_text("—")
        page.set_input_files("#file", ROOT / "barra-vbt" / video)
        screen = page.locator("#screen")
        expect(screen).to_be_visible()
        expect(page.locator("#kg")).to_have_value(kg)
        expect(page.locator("#run")).to_be_enabled()
        assert abs(page.evaluate("center()[1]") - center_y) <= 2
        page.click("#run")
        expect(page.locator("#hevy-confirmed")).to_have_text("2", timeout=30000)
        expect(page.locator("#hevy-doubtful")).to_have_text("0")
        expect(page.locator("#hevy-comparison")).to_contain_text("Coinciden" if i=="0" else "difiere")
        expect(page.locator("#saveSet")).to_be_disabled()
        assert page.evaluate("exportData().slice(1).every(r => !r.split(';')[2])")
        page.click("#reset")
    page.get_by_role("button", name="Banca", exact=True).click()
    expect(page.locator("#kg")).to_have_value("")
    expect(page.locator("#hevy-link")).to_be_hidden()
    expect(page.locator("#hevy-exercise")).to_have_value("")
    page.click("#hevy-next")
    expect(page.locator("#hevy-page")).to_contain_text("2 de 3")
    choose(page, "1")
    expect(page.locator("#hevy-recorded")).to_have_text("3")
    expect(page.locator("#kg")).to_have_value("137.5")
    # El clip simula un archivo del dispositivo. Probamos también la vía manual.
    page.set_input_files("#file", ROOT / "barra-vbt/bench-demo.mp4")
    screen = page.locator("#screen")
    expect(screen).to_be_visible()
    expect(page.locator("#kg")).to_have_value("137.5")
    page.fill("#kg", "137.25")
    expect(page.locator("#clear")).to_have_text("Marcar a mano")
    page.click("#clear")
    size = screen.bounding_box()
    for y in (68, 248):
        screen.tap(position={"x": 240*size["width"]/640, "y": y*size["height"]/480})
    language(page, "en")
    expect(page.locator("#hevy-page")).to_contain_text("2 of 3")
    expect(page.locator("#hevy-set")).to_have_value("1")
    expect(page.locator("#kg")).to_have_value("137.25")
    expect(page.locator("#run")).to_have_text("Confirm 45 cm and analyze")
    page.click("#trimming > summary")
    page.click("#preview")
    expect(page.locator("#msg")).to_have_text("Preview ready. Check the diameter.", timeout=15000)
    expect(page.locator("#run")).to_be_enabled()
    page.click("#trimming > summary")
    language(page, "es")
    page.click("#run")
    check_reps(page)
    expect(page.locator("#hevy-comparison")).to_contain_text("difiere")
    page.evaluate("document.getElementById('saveSet').onclick()")
    page.click("#openSettings")
    with page.expect_download() as download:
        page.click("#pwa-backup")
    page.click("#closeSettings")
    state = download.value.path().read_text() + page.evaluate("JSON.stringify(localStorage)")
    for marker in ("137.25", "137.5", "private-workout", "Bench Press", "fake-access", "discard-"):
        assert marker not in state, marker
    assert page.evaluate("""async () => (await (await caches.open(BARRA_PWA.CACHE_NAME)).keys())
        .every(r => !r.url.includes('/api/') && !r.url.includes('?'))""")
    page.click("#hevy-disconnect")
    expect(page.locator("#hevy-status")).to_contain_text("desconectado")
    expect(page.locator("#kg")).to_have_value("")
    expect(page.locator("#linkedComparison")).to_be_hidden()
    assert "137.5" not in page.locator("#hevy").text_content()
    assert not page.context.cookies(origin)
    page.fill("#kg", "97.5")
    expect(page.locator("#saveSet")).to_be_enabled()
    assert page.evaluate("exportData()[1].split(';')[2]") == "97,5"
    # El mismo video vuelve al flujo manual con otra carga. El reloj y la
    # asociación de la serie tienen que sobrevivir a dos arranques sin red.
    page.click("#startFromResults")
    page.fill("#sessionTitle", "Banca A")
    page.click("#btnNewSession")
    expect(page.locator("#sessionName")).to_contain_text("Banca A")
    page.click("#saveSet")
    expect(page.locator("#sessionClock")).to_contain_text("1 serie")
    expect(page.locator("#ghost-reference option")).to_have_count(1)
    language(page, "en")
    expect(page.locator("#sessionClock")).to_contain_text("1 set")
    expect(page.locator("#sessionName")).to_contain_text("Banca A")
    assert page.evaluate("exportData()[1].split(';').slice(0,3)") == ["Bench press", "Side view", "97.5"]
    print("OAuth simulado, paginación, clip local, revisión, respaldo y desconexión OK")


def check_ghost_history(page):
    # Cargar el mismo archivo como un análisis nuevo, sin cuenta ni conexión.
    page.get_by_role("button", name="Banca", exact=True).click()
    page.set_input_files("#file", ROOT / "barra-vbt/bench-demo.mp4")
    screen = page.locator("#screen")
    expect(screen).to_be_visible()
    expect(page.locator("#run")).to_be_enabled()
    assert abs(page.evaluate("center()[0]") - 240) <= 2
    page.fill("#kg", "97.5")
    page.click("#run")
    reference = page.locator("#ghost-reference")
    expect(reference).to_contain_text("Mejor local", timeout=30000)
    reference.select_option(label="Mejor local")
    page.click("#ghost-play")
    expect(page.locator("#ghost-hide")).to_be_visible()
    page.fill("#kg", "100")
    expect(reference).not_to_contain_text("Mejor local")
    expect(page.locator("#ghost-hide")).to_be_hidden()
    page.fill("#kg", "97.5")
    expect(reference).to_contain_text("Mejor local")
    page.select_option("#variation", "pausa")
    expect(reference).not_to_contain_text("Mejor local")
    page.select_option("#variation", "")
    expect(reference).to_contain_text("Mejor local")
    page.click("#reset")
    print("Ghost Rep con historial local, cambio de carga y variación sin conexión OK")


def capture_hevy(browser, origin, output):
    # A fresh context keeps saved sessions and language preferences out of the screenshots.
    context = browser.new_context(viewport={"width": 390, "height": 868}, device_scale_factor=3,
                                  is_mobile=True, has_touch=True, locale="es-AR",
                                  timezone_id="America/Argentina/Buenos_Aires")
    try:
        page = context.new_page()
        page.goto(origin + "/?demo=bench")
        expect(page.locator("html")).to_have_attribute("lang", "en")
        page.select_option("#hevy-set", "1")
        page.tap("#hevy-video")
        expect(page.locator("#hevy-confirmed")).to_have_text("2", timeout=30000)
        expect(page.locator("#out")).to_be_visible()
        page.evaluate("() => seek(4)")
        page.wait_for_function("!v.seeking && Math.abs(v.currentTime - 4) < .01")
        output.mkdir(exist_ok=True, parents=True)
        for target, name in [("header", "01-serie"), ("#out", "02-video"), ("#breakdown", "03-velocidad")]:
            if target == "#breakdown":
                page.click("#breakdown > summary")
                page.mouse.move(0, 0)
            page.eval_on_selector(target, "el => el.scrollIntoView({block:'start', behavior:'instant'})")
            page.screenshot(path=output / (name + ".png"), animations="disabled")
    finally:
        context.close()


def check_offline(page, origin):
    page.context.set_offline(True)
    page.goto(origin)
    expect(page.locator("#language")).to_have_value("en")
    expect(page.locator("h1")).to_have_text("Bar speed")
    expect(page.locator("#sessionClock")).to_contain_text("1 set")
    expect(page.locator("#pwa-status")).to_have_text("Ready offline")
    expect(page.locator("#sessionName")).to_contain_text("Banca A")
    page.click("#histSessions")
    expect(page.locator("#sessionHistory")).to_contain_text("Bench press")
    expect(page.locator("#sessionHistory")).to_contain_text("195.00 kg")
    language(page, "es")
    expect(page.locator("#sessionHistory")).to_contain_text("195,00 kg")
    page.click("#histSessions")
    expect(page.locator("#sessionClock")).to_contain_text("1 serie")
    expect(page.locator("#sessionName")).to_contain_text("Banca A")
    page.click("#finishSession")
    expect(page.locator("#activeWorkout")).to_be_hidden()
    page.click("#newSession")
    page.fill("#sessionTitle", "Banca B")
    page.click("#btnNewSession")
    expect(page.locator("#sessionName")).to_contain_text("Banca B")
    page.goto(origin)
    expect(page.locator("#sessionName")).to_contain_text("Banca B")
    page.click("#histSessions")
    expect(page.locator("#sessionHistory")).to_contain_text("Banca A")
    expect(page.locator("#sessionHistory")).to_contain_text("195,00 kg")
    expect(page.locator("#sessionHistory")).to_contain_text("Banca B")
    page.click("#histSessions")
    page.click("#finishSession")
    expect(page.locator("#activeWorkout")).to_be_hidden()
    print("Dos sesiones independientes en el mismo día y recuperación sin red OK")
    check_ghost_history(page)
    page.click("#hevy-panel > summary")
    page.click("#hevy-try")
    choose(page)
    page.click("#hevy-video")
    check_reps(page)
    language(page, "en")
    expect(page.locator("#hevy-description")).to_contain_text("Paused bench press")
    expect(page.locator("#hevy-status")).to_have_text("Comparing with sample data.")
    expect(page.locator("#title")).to_have_text("Bench press · 2 reps")
    language(page, "es")
    page.select_option("#hevy-set", "2")
    expect(page.locator("#kg")).to_have_value("102.06")
    page.click("#hevy-disconnect")
    expect(page.locator("#kg")).to_have_value("")
    page.click("#reset")
    page.get_by_role("button", name="Sentadilla", exact=True).click()
    page.click("#demo")
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    expect(page.locator("#title")).to_contain_text("Sentadilla · 2 rep.")
    print("PWA sin red, serie ficticia, kg/lb y flujo manual OK")

    page.click("#reset")
    page.click("#hevy-try")
    for lift, title, kg, end_speed in [
        ("Sentadilla", "Barbell squat", "150", .357),
        ("Peso muerto", "Sumo deadlift", "180", .367),
    ]:
        page.get_by_role("button", name=lift, exact=True).click()
        expect(page.locator("#hevy-set")).to_have_value("")
        page.select_option("#hevy-set","0")
        expect(page.locator("#hevy-confirmed")).to_have_text("—")
        page.click("#hevy-video")
        expect(page.locator("#hevy-confirmed")).to_have_text("2", timeout=30000)
        expect(page.locator("#hevy-comparison")).to_contain_text("Coinciden")
        speeds=page.evaluate("reps.map(r=>r.mean)")
        assert abs(speeds[0]-.50)<.04 and abs(speeds[1]-end_speed)<.04, speeds
        language(page, "en")
        expect(page.locator("#hevy-description")).to_contain_text(title)
        expect(page.locator("#kg")).to_have_value(kg)
        expect(page.locator("#hevy-comparison")).to_contain_text("Counts match")
        expect(page.locator("#ghost-play")).to_be_visible()
        expect(page.locator("#coachPreview")).to_be_visible()
        if lift == "Peso muerto":
            marker = page.locator("#sticking button")
            expect(marker).to_have_count(1)
            expect(marker).to_have_attribute("data-rep", "2")
            marker.click()
            expect(page.locator("#interval")).to_contain_text("Segment 2")
            page.wait_for_function("!v.seeking && v.currentTime > 4.5 && v.currentTime < 5.0")
        else:
            expect(page.locator("#sticking button")).to_have_count(0)
        language(page, "es")
    page.click("#hevy-disconnect")
    expect(page.locator("#kg")).to_have_value("")
    print("Sentadilla y peso muerto con series y videos sin conexión OK")


def check_auto_disc(page, origin):
    # Correcciones sobre archivos locales, con la PWA ya sin conexión.
    page.goto(origin)
    screen = page.locator("#screen")
    run = page.locator("#run")
    manual = page.locator("#clear")
    retry = page.locator("#detectDisc")

    def drag(x, y, dx, dy):
        rect = screen.bounding_box()
        left, top = rect["x"], rect["y"]
        sx, sy = rect["width"]/640, rect["height"]/480
        page.mouse.move(left + sx*x, top + sy*y)
        page.mouse.down()
        page.mouse.move(left + sx*(x+dx), top + sy*(y+dy), steps=6)
        page.mouse.up()

    def clip(filters):
        file = Path(tmp)/"clip.mp4"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", ROOT/"barra-vbt/demo.mp4",
                        "-vf", filters, "-frames:v", "10", file], check=True)
        page.set_input_files("#file", file)
        expect(screen).to_be_visible()

    with tempfile.TemporaryDirectory() as tmp:
        clip("split[a][b];[a][b]hstack,scale=640:240,pad=640:480:0:120")
        expect(page.locator("#msg")).to_have_text("Tocá el disco que querés seguir.")
        expect(run).to_be_disabled()
        rect = screen.bounding_box()
        for cx in (480, 160):
            screen.tap(position={"x": rect["width"]*cx/640, "y": rect["height"]*173/480})
            expect(run).to_be_enabled()
            assert abs(page.evaluate("center()[0]") - cx) <= 2
        drag(160, 173, 15, 20)
        x, y, r = page.evaluate("center()")
        assert abs(x-175) < 3 and abs(y-193) < 3
        drag(x+r, y, 12, 0)
        assert abs(page.evaluate("center()[2]") - r-12) < 2
        page.click("#next")
        expect(run).to_be_disabled()
        expect(page.locator("#msg")).to_have_text("Tocá el disco que querés seguir.")
        screen.press("Enter")
        expect(run).to_be_enabled()
        page.click("#reset")

        clip("scale=448:480,pad=640:480:96:0")
        page.click("#rear")
        expect(run).to_be_enabled()
        x, y, r = page.evaluate("center()")
        assert abs(r-90) <= 2
        side = page.evaluate("marks[2][0]")
        drag(side, y, 8, 0)
        assert abs(page.evaluate("marks[2][0]") - side-8) < 2
        assert page.evaluate("center()[2]") == r
        page.click("#clear")
        expect(run).to_be_disabled()
        expect(retry).to_be_visible()
        retry.click()
        expect(run).to_be_enabled()
        page.click("#reset")
        clip("drawbox=color=black:t=fill")
        page.click("#side")
        expect(page.locator("#msg")).to_have_text("No se detectó el disco. Tocá el borde superior.")
        expect(run).to_be_disabled()
        rect = screen.bounding_box()
        for y in (0.3, 0.7):
            screen.tap(position={"x": rect["width"]/2, "y": rect["height"]*y})
        expect(run).to_be_enabled()
        expect(manual).to_have_text("Recalibrar")
        page.click("#reset")
    # Un archivo local con el disco en el suelo, sin marcas de la demo.
    page.locator('#tabs [data-lift="Peso muerto"]').click()
    page.set_input_files("#file", ROOT / "barra-vbt/deadlift-demo.mp4")
    expect(page.locator("#views")).to_be_hidden()
    expect(retry).to_have_text("Detectar disco")
    expect(retry).to_be_visible()
    expect(run).to_be_enabled()
    assert abs(page.evaluate("center()[1]") - 360) < 3
    page.click("#trimming > summary")
    page.click("#setStart")
    page.click("#trimming > summary")
    page.locator("#seek").fill("0.4")
    expect(run).to_be_enabled()
    expect(page.locator("#msg")).to_contain_text("Disco detectado")
    assert page.evaluate("trimStart === 0 && Math.abs(v.currentTime - 0.4) < .002")
    retry.click()
    expect(run).to_be_enabled()
    assert page.evaluate("Math.abs(trimStart - 0.4) < .002")
    expect(manual).to_have_text("Marcar a mano")
    manual.click()
    expect(run).to_be_disabled()
    expect(retry).to_be_visible()
    retry.click()
    expect(run).to_be_enabled()
    run.click()
    expect(page.locator("#out")).to_be_visible(timeout=30000)
    assert page.evaluate("Math.abs(start - 0.4) < .002")
    expect(retry).to_be_hidden()
    page.click("#adjustVideo")
    manual.click()
    expect(retry).to_be_visible()
    expect(run).to_be_enabled()
    page.click("#reset")
    print("Detección automática, reintento, recorte y corrección en peso muerto sin red OK")


if __name__ == "__main__":
    with fixture() as (base, spki), sync_playwright() as pw:
        binary = os.getenv("CHROME_BIN")
        browser = pw.chromium.launch(executable_path=binary, channel=None if binary else "chrome",
                                     args=["--ignore-certificate-errors-spki-list=" + spki])
        context = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True,
                                      has_touch=True, locale="es-AR",
                                      timezone_id="America/Argentina/Buenos_Aires")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            page.goto(base)
            expect(page.locator("html")).to_have_attribute("lang", "en")
            expect(page.locator("link[rel=manifest]")).to_have_attribute("href", "manifest-en.webmanifest")
            language(page, "es")
            for slug, label in [("squat", "Squat"), ("deadlift", "Deadlift")]:
                page.goto(base + "/?demo="+slug+"&lang=en")
                expect(page.locator("#tabs .sel")).to_have_text(label)
                expect(page.locator("#hevy-panel summary").first).to_contain_text("Hevy sets")
                expect(page.locator("#hevy-set")).to_have_value("")
            page.goto(base + "/?demo=bench&lang=en")
            expect(page.locator("#tabs .sel")).to_have_text("Bench press")
            expect(page.locator("#hevy-set")).to_be_visible()
            expect(page.locator("#hevy-set")).to_have_value("")
            expect(page.locator("#hevy-notice")).to_have_attribute("href", "./privacy.html#en")
            assert not errors, errors
            page.goto(base)
            expect(page.locator("html")).to_have_attribute("lang", "es")
            expect(page.locator("link[rel=manifest]")).to_have_attribute("href", "manifest.webmanifest")
            check_layout(page, base)
            check_simple_view(page, base)
            check_oauth_preserves_work(page, base)
            check_link(page, base)
            shots = os.getenv("BARRA_SHOTS")
            if shots:
                capture_hevy(browser, base, Path(shots))
            check_offline(page, base)
            check_auto_disc(page, base)
            assert not errors, errors
        finally:
            if errors:
                print(errors)
            browser.close()
