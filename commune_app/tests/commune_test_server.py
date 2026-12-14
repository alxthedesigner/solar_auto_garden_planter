"""Starts the real Commune app (offgrid.py) for tests, with all of its data in a throwaway folder.

Your own settings, drive, field finds and planter data are never read or changed: every path the app writes to
is pointed at `tmp`. The planter's SD card is the folder `tmp/sdcard`: create it to "plug the card in". Used by test_compare_api.py, and run as a script by ui/planter_ui_test.mjs:
    python3 tests/commune_test_server.py <tmp folder>     (prints "READY <port>" once it's listening)
"""

import os
import socket
import sys
import threading

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start(tmp, seed=None):
    """Returns (server, port, offgrid module). `seed(planter_dir)` can fill the planter folder before it starts."""
    port = free_port()
    os.environ["OFFGRID_PORT"] = str(port)  # the app only accepts POSTs from its own port
    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    import offgrid
    offgrid.UI_PORT = port
    offgrid.SETTINGS_FILE = os.path.join(tmp, "settings.json")
    offgrid.PACKAGES_FILE = os.path.join(tmp, "packages.json")
    offgrid.packages.clear()  # your own saved packages were read when offgrid loaded: the tests start with none
    offgrid.LOCAL_FIELD = os.path.join(tmp, "field-id")
    offgrid.settings.clear()
    offgrid.settings.update({"drive": "", "flavours": {}, "scanAlways": False, "autoConnect": False, "topicEdits": {},
                             "userTopics": {"cats": [], "topics": []}, "folders": {}, "favorites": None})
    offgrid.docker_ok = lambda: False

    def no_internet(*_a, **_k):  # the source websites' pictures of finds aren't fetched in tests
        raise OSError("tests don't use the internet")
    if not os.environ.get("COMMUNE_TEST_INTERNET"):
        offgrid._fetch = no_internet
    pdir = os.path.join(tmp, "planter")
    offgrid.planter_dir = lambda *parts: os.path.join(pdir, *parts)
    # The planter's SD card: "plugged in" while the folder tmp/sdcard exists, so tests can plug it in and out.
    card = os.path.join(tmp, "sdcard")
    import planter
    planter.find_cards = lambda: [{"path": card, "name": "PLANTER-SD", "logs": 0, "settings": False}] if os.path.isdir(card) else []
    if seed:
        seed(pdir)
    srv = offgrid.ThreadingHTTPServer(("127.0.0.1", port), offgrid.Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port, offgrid


def seed_planter(pdir):
    """A planter with two zones that has reported a few readings and waterings, so the sensor rows have numbers."""
    import planter
    import datetime
    now = datetime.datetime.now(datetime.timezone.utc).replace(minute=0, second=0, microsecond=0)
    iso = lambda h: (now - datetime.timedelta(hours=h)).isoformat().replace("+00:00", "Z")
    readings = [{"time": iso(h), "zones": [{"zone": 1, "moisture": 50 + h % 5}, {"zone": 2, "moisture": 30 + h % 7}],
                 "soilTemp": 21, "airTemp": 33 if h in (4, 7) else 24 + h % 3, "battery": 80 - h % 10, "solarV": 5.2 if h % 24 < 12 else 0.2}
                for h in range(1, 72, 3)]
    events = [{"time": iso(h), "type": "watered", "zone": 1, "ml": 1000} for h in (5, 29, 53)]
    planter.import_package(pdir, {"communePlanterPackage": 1, "id": "test-1", "device": {"id": "planter-test", "name": "Test planter"},
                                  "readings": readings, "events": events,
                                  "settings": {"layout": {"zones": [{"zone": 1, "tank": 1}, {"zone": 2, "tank": 1}], "tanks": [{"tank": 1}]}}},
                           "test")


if __name__ == "__main__":
    srv, port, _ = start(sys.argv[1], seed_planter)
    print(f"READY {port}", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        pass
