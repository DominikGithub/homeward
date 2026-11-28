# Homeward

A 3D space game about getting home.

A failed fold jump threw you into **Andara**, a small galaxy far from the Milky Way. Your
scout ship is cracked and nearly out of fuel. Fly anywhere, using real orbits and gravity
assists. Land on worlds and walk around them, mine them, build bases, and keep upgrading
your ship until it can cross **the Long Dark**, the empty gap between the two galaxies, to Earth.

There are three ways across:
- a **fast** ship (fusion or lattice drive) that crosses in weeks
- a **slow ark** that feeds itself and hops between rogue worlds, where your **robot
  probes** have already built fuel depots
- something in between

![Title screen](docs/screenshots/title.png)

| | |
|---|---|
| ![Walking on Mirr](docs/screenshots/surface.png) **Walk on every world.** Each planet is a small round globe. Hold E to mine deposits. | ![The craft panel](docs/screenshots/craft.png) **Craft** fuel, plates, circuits, rations, fuel rods and lattice from what you mine. Each recipe says where its output goes and, if you can't make it yet, why. |
| ![A base on Mirr](docs/screenshots/base.png) **Build bases.** A hub, extractors that dig while you're away, and machines that unlock better recipes. | ![Flying in the Kael system](docs/screenshots/system.png) **Fly with real gravity.** Planets orbit their stars. The dashed path shows where you'll drift, and the NEXT marker shows how close you'll pass. |
| ![Ship upgrades](docs/screenshots/ship.png) **Grow the ship.** Engines, tanks, hull, pantry, recycler, sky garden, radiation shield, deflector, sensors, gas scoop. Every module adds mass. | ![The star map and voyage planner](docs/screenshots/map.png) **The star map** shows both galaxies, and the voyage planner tells you whether this ship would survive the trip. |
| ![A robot depot on a rogue world](docs/screenshots/depot.png) **Send robots ahead.** Probes fly to rogue worlds in the void and build depots that make fuel and rations. | ![Skimming a gas giant](docs/screenshots/scoop.png) **Skim gas giants** with a scoop for helium-3, the fuel of fusion. |
| ![Crossing the Long Dark at 64x](docs/screenshots/void.png) **Cross the Long Dark.** Speed up time (up to 64×). Rocks on a collision course drop you out of warp, unless your deflector can handle them. | ![Walking on Earth](docs/screenshots/home.png) **Land on Earth.** Blue sky, sandy beaches and palms, and gravity strong enough that a jump is a small hop. |

See **[GAME_DESIGN.md](GAME_DESIGN.md)** for the full design: resources, recipes, modules,
physics, survival rules, and the numbers behind the three routes home.

## Play

```bash
npm install
npm run build          # → dist/homeward.html  (one file, double-click to play)
```

Or run it in Docker, which serves the game at <http://localhost:8000>:

```bash
docker build -t homeward .
docker run --rm -p 8000:8000 homeward
```

Or use the dev server while developing:

```bash
npm run dev            # http://localhost:8000  (rebuilds on reload)
```

The game saves itself in the browser (`localStorage`): every 20 seconds, on every landing
and launch, and when the tab is hidden. If you die, you can go back to your last landing.

## Controls

Keyboard and mouse. Press **H** in game for help.

| Flying | |
|---|---|
| **W** / **S** | main / reverse thrust (burns fuel) |
| **A** / **D** | turn |
| **Shift** | inside a world's dashed ring: **borrow its gravity** (3× pull, free), as in Borrowed Gravity |
| **L** / **Space** | inside a world's dashed ring: land. Slower than 45 lands at once; faster, the autopilot turns around, brakes, then lands (if it shoots out of the ring while braking, it flies back in) |
| **L** / **Space** near a gas giant | with a gas scoop: the scoop autopilot takes the ship into the helium layer (the half-opaque haze just above the clouds) and circles there until the hold is full or the fuel is down to the reserve. The orbit there is stable, so you can also fly it by hand: keep the low point the HUD shows inside the layer |
| **R** | autopilot: brake against the world whose ring you're in (press again or steer to take over) |
| **N** | set course for the cheapest world you can still refuel at |
| **F** (hold) | the ship flies the burn the Ship OS suggests |
| **E** (hold) | grapple and mine a rock you've matched speed with |
| **,** / **.** | time warp: up to 4× in star systems, 16× between stars, 64× between galaxies |
| wheel, **+** / **−** | zoom · **V** chase camera |

| On a world | |
|---|---|
| **W** / **S**, **A** / **D** | walk, turn · **Shift** run · **Space** jump |
| **E** | hold to mine · use buildings · board the ship (the prompt says exactly what E does) |
| **B** / **C** / **U** | build · craft · ship upgrades |
| **I** | storage: move materials between your hold and this world's base |
| **,** / **.** | let time pass (extractors keep digging, robots keep building) |

| Everywhere | |
|---|---|
| **M** | star map: waypoints, robot probes, voyage planner |
| **I** | storage: what's in your fuel tank, pantry, hold, and each base and depot |
| **Esc** / **P** | pause (also: a salvage tow if you're stranded without fuel) |

Sound: browsers only allow audio after a click. Click the ♪ pill once.

## Where your things are

| Store | Holds | Notes |
|---|---|---|
| **Fuel tank** (ship) | fuel only | Crafted fuel goes straight in. It never uses hold space and can't be unloaded or stored at a base. Refill it by crafting fuel from ice, or at a robot depot. |
| **Pantry** (ship) | rations only | Crafted rations go straight in. |
| **Hold** (ship) | materials and parts | Limited space. Every unit adds mass. Mining fills it first; when it's full at a base, the rest goes to base storage. |
| **Base storage** (one per world) | materials and parts | No limit. Extractors fill it. Crafting, building and upgrades on that world use your hold **and** the base (the base first), so load only what you want to take to another world. |
| **Robot depot** | fuel and rations | Made by the robots. You can take from it (E at the depot) but not store in it. |

![The Storage tab at a base](docs/screenshots/storage.png)

The **Storage** tab (I) shows all of these. On a base it has per-item buttons: **◂ 1 / 10 / all** loads
into the hold, **1 / 10 / all ▸** stores at the base. Machines (Smelter, Fabricator, …) unlock their
recipes on their **whole world**: press C anywhere there, no need to stand next to them.

## Reading the screen

- **Dashed cyan path**: where you drift if you stop thrusting. Its end turns **amber** if
  you'll touch a world and **red** if you'll hit a star or dive into a gas giant.
- **Ship OS panel** (under the gauges, in flight): the flight computer. It plots a course to
  your NEXT waypoint and says the one thing to do next: **burn → coast → brake → land**. While
  a burn is due, a **green arrow** beside the ship shows where to point and a **green dashed
  line** shows the course the burn sets up. Sometimes it says to wait for a launch window.
  The first launch shows a short briefing about it. It also watches your fuel: it warns
  before a **one-way trip** to a world without ice, and when your fuel only just reaches a
  world where you can refuel (with a 10% margin) it says it's your **last chance** and **N**
  sets course there.
- **Dashed ring around a world**: its reach. Inside it, Shift borrows its gravity and L lands.
- **NEXT marker**: your waypoint (set it on the map). "pass 14" means your current path
  passes 14 units from it. The **amber ghost circle** shows where the world will be then.
- **Green numbers** next to C, U and B in the key bar (and on the panel tabs): how many recipes,
  upgrades or buildings you can make right now.
- **Gauges**: fuel, hull, rations (with days left when you're eating from stores),
  radiation dose (100% kills), deflector charge, hold (cargo space).
- **Red rings**: rocks on a collision course, with the days until impact.

## Checks

```bash
npm run check          # data + balance: the starter ship must NOT reach Earth;
                       # the sprinter, the runner and the ark must
npm i --no-save puppeteer-core
npm run build && CHROME=/path/to/chrome node tools/smoke.mjs shots/   # plays the whole loop
```

The smoke test plays through the real UI and keyboard: mining, crafting, base, extractor,
launch, landing, upgrades, a robot depot, gas scooping, a void crossing at 64×, death and
reload, and landing on Earth. It fails on any page error.

## Project layout

| | |
|---|---|
| `src/config.js` | every tuning number: resources, recipes, buildings, modules, physics, survival |
| `src/universe.js` | galaxies, star systems, rogue worlds, orbits, gravity, environment |
| `src/sim.js` | flight physics, trajectory prediction, landing, threats |
| `src/ship.js` | ship stats, mass, Δv (rocket equation), inventory |
| `src/rocks.js` · `src/colony.js` | asteroids · bases, robot probes, depots |
| `src/flightview.js` · `src/surface.js` | the 3D flight scene · the walkable planet |
| `src/earth.js` | Earth's beaches, palms, woods, flowers and wildlife |
| `src/map.js` · `src/ui.js` | star map and voyage planner · HUD and panels |
| `src/models.js` · `src/textures.js` · `src/audio.js` | procedural models, textures, sound (no asset files) |

Built with three.js and esbuild. Same look and stack as Borrowed Gravity.
