# solar_powered_auto_planter

This is a solar powered automated watering planter; a low-powered setup that uses a gravity-driven rainwater collector and runs without an external water line, without a water pump, without any electricity from a socket, and without home wifi (though it is wifi-enabled). This is a piece of self-reliant infrastructure that you can control from your computer (on your home wifi) or on your phone (on the planter's wifi).

Two separate projects live here. Each one works without the other.

```
solar_powered_auto_planter/
  commune_app/                the app you use: Planter, Garden ID and Database tabs
  automated_planter_system/   the planter: firmware, watering logic, Raspberry Pi bridge, build guide, drawings, parts list
```

## How they connect

```
 field identifier ◀──▶ Commune drive ◀──▶ Commune app (Mac/PC) ◀── you
                                            ▲
                                            │ Wi-Fi bridge (Raspberry Pi) · SD card · phone page
                                     automated planter (solar, runs on its own)
```

- **Commune** (`commune_app/`) holds the data: the planter's readings, what the field identifier finds, and the libraries you put on a drive. It never imports planter code; it reads files and talks to the bridge.
- **The planter** (`automated_planter_system/`) keeps watering with no app, no network and no bridge. It never imports Commune code.
- **Any device can be replaced.** A different planter or field identifier works as long as it writes the same files. The formats are in [commune_app/docs/integrations/](commune_app/docs/integrations/); the planter's format is also in [automated_planter_system/docs/commune-format.md](automated_planter_system/docs/commune-format.md).

## What Commune does

- **Planter:** each zone's moisture, watering and plants, a comparison with a normal garden (Compare & impact), and a log of everything, with reports by download or email.
- **Garden ID:** the plants, pests and animals the garden identifier found. Any of them, identified or not, can be added to a planter zone in one click, and then counts in the Planter's Compare and Log tabs.
- **Database:** the offline libraries and websites to put on a drive. Click resources into the queue, save small packages (one subject or project each), and download them to carry to your other devices.

Details are in [commune_app/README.md](commune_app/README.md). Building the planter: [automated_planter_system/README.md](automated_planter_system/README.md).

## License

[Apache License 2.0](LICENSE): free for anyone to use, change and share, including commercially, with a patent grant from every contributor.
