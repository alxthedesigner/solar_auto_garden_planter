# Expand Your Knowledge and Improve Your Community
This is an offline library that gives you the hands-on skills to build a self-sufficient community that can work together for the public good. This system is built for portability and to avoid subscriptions, hidden data collection, restrictions, and full reliance on the internet.



Use Kiwix to download entire websites for self-sufficiency, building personal infrastructure outside of subscriptions, and takes in information you learn in the real world to help you solve and document problems specific to your community

## Off-Grid Library builder

Builds a plug-in survival library on an external drive. It downloads whole websites as Kiwix `.zim` files, organizes them by the topics in [offgrid_topics.txt](offgrid_topics.txt), and adds launchers so any Mac, Windows or Linux computer can browse the drive with no internet.

### Quick start

```bash
./start.command          # first run creates .venv and installs libzim, then opens http://localhost:8642
```

The app opens on a **home page** that explains what Commune is, with three buttons under the title: **Planter**, **Garden ID** and **Database**. Below them, one card for each shows the most important things **at a glance**:

| Card | Numbers | Under them |
|---|---|---|
| **Planter** | driest soil (and its zone), rain drum, battery, last report | a low or empty drum warning, a recent problem, or when it last watered and next checks |
| **Garden ID** | identified, need identifying, pests, last upload | how many pests to add to a zone, or how many finds need you |
| **Database** | drive, free space, topics on your drive, items in your queue | downloads running, no drive chosen, or the drive running out of space |

On every other page those three buttons sit in the top bar as icon buttons, with **Queue** (the download queue) after them; the button for the page you're on is highlighted but stays just its icon, and hovering any of them shows its name. The logo at the top left says just Commune. Commune starts you off with four packages of its own (Outage kit, Camping trip, Fix it yourself, Survival essentials), under **Packages**; **Edit** changes one (editing a Commune package saves your own version, which you can reset).

**Colours.** The landing page and the Database are dark green: page #2E5E51, panels #376A5D, rows #3F7266 with white text, and mint #A8E3CC for anything selected or in your queue. The Planter and Garden ID pages are light: page #F2F8F5, white panels, rows #EAF5F0, and the landing page's green #2E5E51 for anything selected. The queue box is #22483D everywhere.

The **Planter**, **Garden ID** and **Database** pages open with the same kind of banner: the page's logo (its icon beside its title), a short description, a row of numbers, and the page's main controls.

#### Database: choose what goes on the drive

- **The banner:** "The Commune Database", a big search box (search every topic and library), and the number of subjects, topics, libraries and topics already on your drive.
- **Your packages** (in the banner): the packages you saved. **+** puts a whole package in the queue (it turns into **x** to take it out again), and **What's inside** lists its resources. **All packages** opens the full list of packages, with search, **Edit**, **Export** (a `.commune-package.json` file you can send someone) and **Import a package**. Packages are kept in `packages.json` next to the app.
- **Picking resources:** click a resource to open its details: what it is, its size and status, every version, the topics it covers, its website, and **your notes** (up to 2,000 characters, kept on this computer; the row then says "Your notes"). **Add to queue** is there too, and the eye button previews the website or file, and **+ Add** on the row adds it without opening anything. A resource in your queue turns mint and says "In your queue". The eye button previews it.
- **Topics** are in the sidebar on the right. The pencil on each topic box renames it or changes which libraries it lists (**Reset to Commune's version** undoes it).
- **Add** opens **Add a resource**: pick a main topic and a category (or make new ones with **+ New main topic…** / **+ New topic…**), then a website address (the eye button previews it) or a file (PDF, Word or PNG). Websites are copied with zimit when you download (needs Docker running); files are copied to the drive right away. **Add Resource to Category** on each topic card does the same for that topic. A website's pencil edits it afterwards.
- **The queue box:** on the Database page, while anything is queued, a box sits at the bottom right. The landing page always has it. It is dark green everywhere. Its count is in a big circle that pops each time you add something. Click its title bar ("Your queue · 2 items · 1.7 GB") to open or close it; while it is closed, **+ box** beside the arrow saves the queue as a package. A package in the queue opens its "What's inside" list when you click anywhere on it. It has the same list as the **Queue** button in the top bar; a package in it can be opened to see the resources inside. Under the list: **Clear**, **+ (box icon)** to save the queue as a package, and **Download this queue** (or **Choose a drive →** when no drive is picked yet).

**Packages** are meant to be small: one subject or one project each, so they're easy to download to a drive and carry to your other devices, with the data and websites always with you. The queue is a package too: download it now, or save it for later.

#### Download and Build & test

1. **Download** (choosing a drive). Pick one of two options: **Can Commune look for removable drives?** (Commune asks first, and only lists USB sticks, SD cards and external drives) or **Use a folder or another disk** (type a path and click **Use this folder**). Each drive card says whether it's a good fit (FAT32's 4 GB limit, low space). "How much space do you need?" compares the drive with the Essentials and with everything. **Download & continue** starts the downloads into one folder on the drive: `OfflineCommuneData/`, or the package's name when you download a package. If the drive already has a library (including an older `OfflineLibrary/` folder), Commune keeps using that folder.
2. **Build & test the drive.** Watch downloads finish, tick which computers should open the drive, then click **Build drive** (it adds the reader apps too). The app tells you when something new needs another build. **Start reader** lets you test it.

Next time you open the app, it asks before reconnecting to your drive. Choose **Connect, and don't ask again** to skip that (and **Yes, and don't ask again** to skip the drive-scan question); **Ask me again** on the Download page turns both prompts back on.

#### Forms

Every form works the same way: anything missing or wrong turns red on the field itself, with what to fill in written under it (for example "Pick the day it was watered." or "Soil pH goes from 0 to 14."), the cursor goes to the first one, and nothing is saved until it's fixed. If Commune was left running while it was updated, a pop-up that can't save says to restart Commune instead of showing a server error.

### Garden identification

The **Garden ID** button in the top bar opens the finds from the garden identifier, a handheld scanner for the plants, pests and animals in your planter. (It can still scan languages, tech and first aid; those are kept under **Other scans**.) The device looks things up in the drive's libraries and saves everything it scanned since its last upload as one package in the drive's `field-id/inbox/` folder. Commune imports it automatically as soon as the drive is plugged in.

- The page opens with its banner, in the light look: a search box, the number of finds, pests, finds that need identifying and finds added to a zone, with no drive notice. Under the banner, **Identified** and **Needs identification** sit side by side with a **Filter** button to their right, which opens the kinds of finds (Pests, Plants, Animals & bugs…) in a pop-up and shows which kind is on. Clicking a find opens everything about it (facts, sources, identifying it, its zones, your notes) in a pop-up in the page's light colours, so the list stays short. Finds are split into **Identified** and **Needs identification**, which holds anything the device was less than 80% sure about. Filter by **Pests** (animals and bugs the device says harm your plants), **Plants**, **Animals & bugs**, **Mold & fungi** or **Other scans**. Each filter shows how many finds it has, and the one you pick is remembered.
- **Add to planter** (on every plant, pest, animal or fungus, identified or not) opens a pop-up on the same page. One that isn't identified yet goes in under the device's best guess, which you can change; you can identify it later. Pick the zone, what it is (pest, plant-eating animal, mold or disease, algae, weed, or helpful visitor), about how many, the date and, if you like, which plant it was on. It counts in the Planter's Compare and Log tabs and in the plant journey. The card then says where it was seen and how often. A plant can instead be marked **Something I'm growing here**, which links it to the zone.
- **Resolved?** shows on a find while a problem it was added to a zone for (a pest, weed, mold…, not a helpful visitor) is still going on. Its pop-up asks how it ended: it went away on its own; you fixed it, with what you did (up to 200 words); or it was never solved and ended in a loss. Every open time it was added to a zone is marked resolved, the card then says how it ended, the Planter stops counting it as a recent problem, the Log lists it, and Compare shows **Problems you fixed** and **Problems that ended in a loss**, so you can see over time whether what you do is working.
- **Zones look the same everywhere:** a coloured dot, then the zone's number and name ("Zone 2 · Greens"), on Garden ID cards, the Planter page, the Log, Compare and the landing page. A find in no zone shows an empty grey dot and "Not in the planter yet". On the Planter page, every pest, weed, mold or other problem in a zone has its own **Resolved?** button, including ones logged by hand.
- Each find shows what you can do with it, and **Good for** tags for its uses (eating, clothing, pest control, wound healing, plumbing…). For example: how to water, plant and harvest seeds from a plant, and its dangerous look-alikes (mushrooms are labelled as fungi); whether an animal is dangerous, a pest to your plants, safe to touch or feed, and how long it keeps if you eat it; what a piece of hardware or software needs, its hazards, and how to maintain or secure it; how to apply a first-aid item, and whether it needs a medical professional. Danger words make a tag red, and safe ones make it green.
- **Summaries are quotes only.** Each one is copied word for word from a library on the drive, with a link to where it came from.
- Every source and quote shows its **source website**: the web page the information comes from. Commune works it out from the library when the device doesn't send it.
- Language finds show the text, its translation and pronunciation, history, and who speaks it worldwide and in a country you pick. **Hear it** buttons use the device's recordings, or the computer's built-in voices. They link to the Wiktionary for that language if it's on the drive (start the reader in step 3 first), or offer to add it to your queue, plus any beginner videos and lessons.
- Finds show as condensed cards (photo, name, how sure the device was, two key facts). Click one to open everything about it, and **Show less** to fold it back.
- The search bar searches every find: names, uses, facts, quotes, places, your sources and your notes.
- To identify a find yourself, pick one of the device's guesses or type your own answer, then add **your source** (a website, book, field guide, person, or a library on the drive) and its **source website**. Both are required, except that a person you asked needs no website. The find moves to Identified, marked **Identified by you** with its source. **Not right?** moves it back.
- Everything you identify yourself goes into your knowledge base, `field-id/knowledge.json`. The field identifier searches it every time it scans, so your knowledge grows with every find. When the device's guess matches something you identified before, the card says so and links to your earlier find.
- Every find has a **Your notes** box, which saves as you type.

Finds, photos and notes are kept on the drive in `field-id/`. With no drive connected, they're kept next to the app in `field-id/` instead. The first time the page opens, it loads **Sample finds (Commune)**, one test find for each kind (when there are no finds at all, **Load sample finds** brings them back). `field-id/device.json` tells the device which libraries and dictionaries are on the drive and when its last upload arrived. The package format is in [docs/integrations/field-identifier.md](docs/integrations/field-identifier.md), with an example at [docs/field-package.example.json](docs/field-package.example.json).

### Planter

The **Planter** button opens the automated planter. Its banner shows the number of zones, crops growing, the battery and when the planter last reported, with how it reaches Commune and **Check for new readings**; notices such as "No readings yet" sit just under the banner. The page shows soil moisture for each zone, the rain drums, battery and solar, and soil and air temperature, with a moisture and temperature chart (a day, a week or a month). It shows the zones and rain drums the planter reports it has (up to 8 zones and 4 drums). Each zone's watering is set in its box: **when to water** (when the soil gets dry, or on a schedule every N days), how much, and the most per day. Plants you identified on the Garden identification page can be linked to a zone from **+ Add a crop**. Each zone's box lists the **pests and visitors** seen there (how often, and when last), and **+ Log a pest or visitor** adds one, by name or picked from what you identified. A closed zone's summary warns when pests or problems were spotted in the last 30 days.

Planter data is kept on this computer, in `planter/` next to the app, not on the drive. Under **Connections** (on the Log tab):
- **SD card:** plug in the planter's card, then **Import readings** or **Write settings to card**.
- **Phone page:** settings changed on the planter's own hotspot page show up as a notice, with **Keep the planter's settings** or **Send Commune's settings to it**.
- **Wi-Fi bridge:** enter the Raspberry Pi's address and key. Commune collects new readings every 2 minutes while it's open, and sends your settings.

The format is in [docs/integrations/planter.md](docs/integrations/planter.md). The planter itself (firmware, bridge, build guide) is a separate project, `automated_planter_system/`.

#### The Planter page: Watering, Compare & impact, and Log

The Planter page has three tabs. Every sidebar is on the right. Every button that logs something opens a short form in a pop-up, right where you are. Every table and list shows 10 rows, then **Show more**.

- **Watering:** one box per planter zone. Each box can open and close; zones start closed, and what you open is remembered until you sign in again (the same goes for **Log something**). A line separates each part of a zone's box.
  - The **pencil** renames a zone (Commune still knows it as zone 1, zone 2…) and sets it up as the **auto planter** or a **normal garden** (sensor only: turn its watering off for a fair comparison; the box warns you if you don't).
  - **Plants in this zone:** each planting with **Harvest**, **Record a loss** and **Plant journey**. **+ Add a crop** picks a crop (or adds a new one), and can set the zone's watering from that crop's **preset**. Presets are in the same pop-up: use, edit, add your own.
  - **Pests and visitors:** everything spotted in the zone (pests, plant-eating animals, mold, algae, weeds, helpful visitors), added here or from Garden identification.
  - **Water schedule:** everything the zone runs on, set for each zone on its own: when and how much it waters, its watering times (a 24-hour grid or a shortcut), the battery it needs, when to warn about its drum, how often to take a reading and report, and the tank's name. **Water automatically** sits underneath. Nothing is sent until you press **Save**, which shows up as soon as you change something (or **Discard** to put it back). Saved changes reach the planter the next time it reports in. The planter has one clock, so it takes readings and reports as often as the most frequent zone asks.
  - Below: the rain drum (waterings left), battery, temperature (outside air and soil, °F), and a **moisture and temperature** chart where you click a line's name to make it stand out.
- **Plant journey** (from a plant's box, in a pop-up over the page): its **lifecycle** as stage icons from seed to harvesting. Click a stage to set it; the pop-up asks the date first (and pounds picked, for harvesting), and warns before moving a plant back. Three graphs (growth against the usual pace, moisture and temperature since planting, and harvest so far) are each compared with the same crop in the other kind of bed, with **What this means** in plain words for the graph shown. The **?** next to "Usual pace" explains it and lets you set your own days for that crop.
- **Compare & impact:** **Planter vs gardening impact**, grouped A–Z as Conditions, Cost, Harvest, Household (the family check-ins) and Resources, for the year so far or all time. **Results** shows what changed, worked out from those same rows. Under Conditions, **Pests and animals spotted**, **Mold or disease spotted**, **Algae spotted**, **Weeds spotted** and **Helpful visitors spotted** count each time one was logged in a bed's zones (fewer problems is better, more helpful visitors is better). They stay blank until the first one is logged. **Comparison settings** holds the beds' sizes and water, and the prices and numbers the comparison is worked out from.
- **Log:**
  - The **metrics log** has every number from Compare & impact for any time span (this week, this month, the season, the year so far, all time, or dates you pick).
  - The **changelog** has everything you and the planter did, newest first, ten at a time; your entries can be edited or deleted.
  - **Download report** saves either or both as a spreadsheet file (CSV) to this computer, or onto the planter's SD card when it's plugged in. Sending it to a phone needs a planter firmware update first.
  - **Email reports** sends them by itself every day, week, month or year, or once for dates you pick.
  - **Connections** lists the ways readings reach Commune: SD card first (fully offline), the phone page, then the Wi-Fi bridge.

Families are recorded by a code, not a name. Crop days, serving sizes and grocery prices are rough built-in numbers; change prices under **Prices and numbers** and a crop's pace with the **?** on its journey. It's all kept in `planter/compare.json`; the numbers are worked out in `planter_compare.py`.

**Email reports** need a mail server. Set these before starting Commune: `COMMUNE_SMTP_HOST` (and `COMMUNE_SMTP_PORT`, default 587, `COMMUNE_SMTP_USER`, `COMMUNE_SMTP_PASSWORD`, `COMMUNE_SMTP_FROM`). Without one, reports are kept and go out once it's set. Commune checks every hour and sends what's due whenever the computer is online.

### Tests

`tests/run_tests.sh` runs every test:
- the Planter page's calculations and the garden sightings (Python: `tests/test_planter_compare.py`, `tests/test_planter_pages.py`, `tests/test_garden_sightings.py`)
- the API, against the real server (`tests/test_compare_api.py`)
- the Planter page itself, with every button, form and pop-up clicked in a headless Chrome (`tests/ui/planter_ui_test.mjs`)
- every screen and every pop-up form: each page opens with its parts in place (banners, logos, buttons), and a form with something missing or wrong marks it in red with what to fill in and saves nothing until it's fixed (`tests/ui/forms_ui_test.mjs`)
- the Database: clicking resources into the queue, the queue box, and saving and adding packages (`tests/ui/database_ui_test.mjs`)

The browser tests need Node 22+ and Google Chrome; nothing else to install. They share their setup in `tests/ui/harness.mjs` and run one file at a time. The tests use a throwaway folder (with a pretend SD card and no saved packages), so your own data is never touched.

When Claude Code edits Commune in this repository, a hook in `.claude/settings.json` runs `tests/run_tests.sh` at the end of its reply if any code, page or test changed, and has it fix anything that fails.

Off-grid: plug in the drive and double-click `START-Mac.command` or `START-Windows.bat`, or run `sh START-Linux.sh`. The browser opens the Off-Grid Field Guide.

### Where content comes from

| Source | What it is |
|---|---|
| **Kiwix catalog** | 46 real ZIMs mapped to topics in [catalog.json](catalog.json): WikiMed, Military Medicine, zimgit Water/Food/Knots/Post-Disaster, Wiktionary (EN/ES/FR/ZH), Wikipedia EN/ES, iFixit, Ham Radio Q&A, Outdoors Q&A, Gardenology, Ready.gov, and others. Sizes and download URLs are fetched live from `library.kiwix.org`, so you always get the newest version. |
| **Off-Grid Field Guide** | A pseudosite generated by [build_guide.py](build_guide.py) from [guide_content.py](guide_content.py), with one quick-reference page per topic. It is the drive's home page and links into every library on the drive. It covers topics that have no dedicated ZIM, such as tracking, smoking food, traps, and predator defence. |
| **zimit crawls** | Any website you choose, crawled in Docker (`ghcr.io/openzim/zimit`) and tagged to a topic. |

Some libraries come in several **flavours**: `maxi` (full), `nopic` (no images), and `mini` (intros only). Each row has a picker. Large ones default to `nopic`.

Downloading every library at the default flavours needs about **127 GB**, and full English Wikipedia alone is 49 GB. The essentials (medicine, water, food, knots, outdoors, radio, mechanics) fit in under 10 GB.

### Drive layout

```
OfflineCommuneData/             (or your package's name)
  zim/                      all .zim files (offgrid-field-guide.zim is the home page)
  kiwix-tools/<platform>/   kiwix-serve for each OS you installed
  library.xml               Kiwix index of zim/
  START-Mac.command  START-Windows.bat  START-Linux.sh
  README-FIRST.txt
  custom.json               websites you crawled
  field-id/                 field identifier uploads, photos, your notes, and device.json
```

Phones and tablets can open the `.zim` files directly with the free Kiwix app.

### Notes

- **Format the drive as exFAT** (or APFS/NTFS/ext4). FAT32 can't hold files over 4 GB; the app warns you and blocks those downloads.
- Downloads resume if interrupted: queue the same library again.
- Crawls copy the ZIM out of the container with `docker cp`, so Docker file-sharing settings don't matter. Only crawl sites you're allowed to copy, and set a page limit.
- Edit [catalog.json](catalog.json) to add topics or map more Kiwix libraries. Library names come from https://library.kiwix.org.
- The field-guide pages are short references, not a substitute for first-aid or firearms training.
