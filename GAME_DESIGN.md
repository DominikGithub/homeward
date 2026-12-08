# Homeward: game design

## The pitch

You are a human in a small spacecraft, two galaxies from home. You can fly anywhere. To
get home you must make the ship **better**, and that takes many different materials
from many different worlds. The gap between the galaxies (the **Long Dark**) is too long,
too empty and too radioactive for the ship you start with. How you beat it is your choice:

- **Go fast**: a lattice drive crosses in about five months, a fusion drive in about ten.
  It needs rare materials
  (uranium, helium-3, crystal), and at that speed a pebble is a bomb, so you need radar or
  a deflector.
- **Go big and slow**: an ark that feeds itself (recycler + sky garden) and is shielded
  against radiation. It is too slow to cross in one go, so it hops between rogue worlds,
  where **robot probes** you sent ahead have built **depots** with fuel and rations, and
  where you can rest to heal radiation.
- **Something in between**: fusion plus a bigger pantry.

The design takes its look and its gravity idea from Borrowed Gravity: Shift still
**borrows** a world's gravity. But now you steer, burn fuel, land, walk, mine and build.

## Pillars

1. **Fly anywhere, with real gravity.** Planets orbit their stars on circular orbits, so a
   flyby can steal real speed (a true gravity assist). The predicted path is always on screen.
2. **Every world is a place.** Landing puts you on a small round planet you can walk around,
   with deposits to mine and room for a base. Every new game scatters the deposits anew.
3. **Bigger is slower.** Every module has mass. The rocket equation decides how much speed
   a tank of fuel buys. A huge ship needs a better engine or more stops.
4. **The planner never lies.** The star map's voyage planner shows, for the ship you have
   now, whether you'd make it: fuel to brake and land, rations, radiation dose, rock warning
   time. It pays for the whole trip (launch, climbing out of the star's well, braking, landing,
   and the days spent speeding up), so a "yes" is a trip the ship can really fly. "Not yet" is
   the hint about what to build next.
5. **Boring stretches are optional.** Time warp (up to 64×) exists for the long empty
   crossings. It drops back to 1× by itself when something needs you.

## Units

- **Time is in days.** 1 day = 1 real second at 1× warp. The HUD shows "Day N".
- Distances are in units, speeds in units/day. A star system is about 1,400 across,
  Andara is about 20,000 across, and the Long Dark is about 100,000 long.
- On the ground, 1 unit is about a metre (the astronaut is 1.8 tall). The HUD shows surface
  gravity in g. The small worlds are 0.15 to 0.35 g and floaty, so a jump clears 2 m. Earth
  is 1 g, so a jump there is a hop of about 25 cm.

## The universe

```
 Andara (start, radius 9.8k)          The Long Dark (~100k)                 Milky Way (radius 31k)
 ┌─────────────────────┐   rim belt                                rim belt  ┌───────────────
 │ Kael ★ (start)      │   ░░░    Wanderer ●   Shoal ∴   Hollow ●   Ember ●   ░░░   Sol ★ Earth
 │ Serrat ★  Ilun ★    │   ░░░                                    Cinder ∴    ░░░
 │        Lastlight ★ ─┼───────────────────────────────────────────────────────────▶
 └─────────────────────┘
```

| System | Worlds (resources) |
|---|---|
| **Kael** (yellow, start) | Mirr: ice world (ice, iron, silicon), the crash site · Tovan: desert (silicon, iron, ice) · Ossa: living world (carbon, ice, iron) · Brann: gas giant with rings (helium-3) · Kesh: Brann's moon (ice, iron, **uranium**) · asteroid belt (iron, silicon, ice) |
| **Serrat** (red dwarf) | Cinder: volcanic (**uranium**, iron, silicon) · Ashar: red desert (silicon, iron, ice) · Velm: gas giant (helium-3) |
| **Ilun** (blue, extra radiation) | Vitra: crystal world (**crystal**, silicon, iron) · Hesk: ice giant (helium-3) · Nim: icy moon (ice, **crystal**, iron) · belt with crystal rocks |
| **Lastlight** (orange, at the rim) | Harbor: living world with everything common (ice, carbon, iron, silicon) · Thule: rock (iron, **uranium**, silicon, ice) |
| **The Long Dark** | rogue worlds **Wanderer** (ice, iron, carbon), **Hollow** (ice, silicon, uranium) and **Ember** (ice, carbon, iron), each with only a few deposits · rock fields **The Shoal** and **Cinder Drift** · random loose rocks |
| **Sol** (Milky Way) | **Earth** (land here to win; it should feel like home: sandy beaches with palms leaning out to sea, leafy woods and snowy pines, flowers, and as an easter egg rabbits that bolt when you come close and gulls circling overhead; instead of the space drone you hear a breeze, birdsong by day, and the sea, louder the nearer the water) · Moon · Mars · Jupiter |

Every raw resource can be found in Andara (the balance check enforces this).

## Resources and crafting

Raw: **ice, iron, silicon, carbon, uranium, helium-3 (scoop only), crystal**.

**Deposits.** Every new game rolls its own layout: how many units each deposit holds and where
it lies differ from game to game (the seed is saved with the game). Every world keeps 2–3
deposits of its most common resources next to the landing pad, one of them a few steps (5–9 m)
from where you step out of the ship; on Mirr that one is ice. `npm run check` tests this for 200
seeds on every world. Seed 0 is the old fixed layout, which the RL bridge and older saves use.

| Recipe | In | Out | Where |
|---|---|---|---|
| Fuel | 2 ice | 6 fuel | ship's field kit (anywhere, even in flight) |
| Hull patch | 1 plate | +25 hull | field kit |
| Emergency rations | 3 carbon | 3 rations | field kit |
| Bulk fuel | 3 ice | 18 fuel | Electrolyser |
| Alloy plates | 2 iron | 1 plate | Smelter |
| Circuits | 2 silicon + 1 iron | 1 circuit | Fabricator |
| Rations | 2 carbon + 1 ice | 8 rations | Greenhouse |
| Fuel rods | 3 uranium + 1 plate | 1 rod | Enricher |
| Lattice | 3 crystal + 1 circuit | 1 lattice | Crystal forge |
| Robot probe | 5 plates + 3 circuits + 1 rod | 1 probe | Robot workshop |

Crafting draws from your hold and, when you're landed at a base, from its storage (the base
first, so the hold stays free). A machine unlocks its recipes on its whole world: the craft menu
(C) works anywhere there. The craft menu groups recipes into **Field kit** (anywhere),
**Machines on this world** and **Locked**, and every recipe you can't craft says why
("Need 2 more Ice", "Fuel tank is full", "Locked: build a Smelter on Tovan").

## Where things are stored

| Store | Holds | Rules |
|---|---|---|
| Fuel tank (ship) | fuel | Crafted fuel goes straight in. Never in the hold, never at a base. |
| Pantry (ship) | rations | Crafted rations go straight in. |
| Hold (ship) | materials and parts | Limited, and every unit adds mass. |
| Base storage (per world) | materials and parts | No limit, but extractors stop filling it at 240 of each material. |
| Robot depot (per world) | fuel, rations | Robots make them. Take only. |

The **Storage** tab (I) shows every store, including bases and depots on other worlds. At a base,
each item has **◂ 1 / 10 / all** (load into the hold) and **1 / 10 / all ▸** (store at the base)
buttons, plus "load all that fits" and "store the whole hold".

## Bases

The first building on a world must be a **Base hub**. It stores what extractors dig, and
its bunk heals radiation quickly (0.6%/day, versus 0.12%/day elsewhere on the ground).
**Extractors** sit on a deposit and dig 0.12 units/day forever, also while you're away.
Every other building unlocks recipes on that world. Bases keep working in game time, so
"let time pass" (warp on the ground) is a real choice.

## The ship

Base mass 6 t. Fuel 0.05 t per unit, cargo 0.03 t per unit. Thrust ÷ mass = acceleration.
Δv = exhaust velocity × ln(full mass ÷ dry mass).

| Module | Levels |
|---|---|
| Engine | Chem (thrust 150, exhaust 330) → Chem II (260, 420) → **Fusion** (420, 1500) → **Lattice** (760, 5200) |
| Fuel tank | 100 → 200 → 350 → 550 (Tank IV needs 2 fuel rods) |
| Hull | 100 → 150 → 220 → 320 HP, and up to 45% less damage |
| Cargo hold | 40 → 80 → 140 → 220 |
| Pantry | 30 → 60 → 110 → 180 rations |
| Recycler | eat 30% / 55% less in deep space |
| Sky garden | grows 0.03 / 0.07 rations a day |
| Radiation shield | Water jacket 30% → Laminate 55% (needs 2 fuel rods) → Magnetic 80% |
| Deflector | vaporises rocks: 120 charge (+6/day) → 300 (+15/day); 15 charge per rock size |
| Sensors | see rocks 600 → 1,800 → 5,000 away |
| Gas scoop | skim a gas giant's helium layer (the haze from 1.35 to 1.8× its radius, no drag) for 2–3.5 helium-3 a day (×0.8–1.4, more lower down); the clouds below give ×1.4–2.2 but drag |

The ship model grows with each module: tanks on the flanks, cargo pods, a habitat wheel,
a garden dome, a radiation jacket, a deflector halo, a bigger nozzle, and armour plates
along the flanks that get wider and darker with each hull level.

## Flying

- **Gravity**: every world in the nearby system pulls (n-body, GM = 15·R² for planets).
  Planets and moons move on circular orbits, so a flyby changes your speed.
- **Borrow (Shift)**: inside a world's dashed ring, its pull is tripled for free. It is
  the Borrowed Gravity move: tighter slingshots, cheap captures.
- **Landing (L / Space)**: inside the ring. Slower than 45 relative, it lands at once and
  costs the fuel to kill your relative speed plus a descent. Faster, the autopilot turns
  retrograde and brakes with the main engine first (R does only the braking). A pass too
  fast to stop inside the ring (turning round plus braking needs more room than is left
  ahead) carries on braking outside it, then flies back in at 25 and lands. L checks the
  fuel for the whole manoeuvre first and says what it needs. Touching ground slower than
  12 is a free touchdown; faster is a crash that costs hull.
- **Launch**: you go to a retrograde circular orbit at half the world's Hill radius
  (between 1.3 R and 2 R). That costs the orbital speed at 2 R × 1.35 in Δv. A prograde
  2 R orbit was too close to the edge of the world's pull: around Mirr the sun dragged it
  back onto the surface within a week.
- **Ship OS** (`src/nav.js`): the flight computer plots a course to the waypoint by
  test-flying a fan of burns (20 directions × 8 sizes, then refined) on a copy of the real
  n-body physics, and keeps the cheapest that reaches the target's ring with enough Δv left
  to brake and land. The search runs 3 ms per frame and plans from where the ship will be
  when it's done, so every burn has a start time. If going now is expensive it also tries
  later departures and may say "wait for the launch window". A test pilot that just follows
  the advice reaches Tovan, Ossa and Kesh from Mirr on nearly every launch date.
- **Fuel safety (lifeline)**: the same search, a little slower, plots courses to the
  nearest three worlds in the system where fuel can be had (ice left in the ground, a base
  with ice or an ice extractor, a robot depot), and from the target onward when the target
  has none (from its parking orbit at the arrival time, with the Δv left after the trip
  and the launch). The Ship OS then warns: **one-way trip** (you couldn't get from the
  target to fuel), **last chance** (fuel ≤ 1.1 × the cheapest trip to fuel, +1: it stops
  recommending burns elsewhere), **no fuel within reach**, or **getting low** (under 1.6×).
  N sets the cheapest of those worlds as the waypoint.
- **Scoop autopilot (L near a gas giant)**: from up to twice the ring out (a steep, fast
  dive can't be pulled out of from inside the ring), it first shapes the orbit's low point
  to 1.45–1.65 R with small sideways burns, coasts down, and brakes into a circle at 1.55 R,
  the middle of the helium layer. Once the whole orbit lies between 1.42 and 1.72 R it stops
  burning: with no drag there the orbit is stable. It hands back the controls (still in
  that orbit) when the hold is full, or when the fuel is down to the lifeline's cheapest
  trip to fuel +10% plus a margin; at the reserve it only burns to keep out of the clouds.
  It decides every physics substep (≤ 0.02 days), so a slow frame rate or 4× warp can't
  make it miss a burn. Flying by hand, the HUD shows the orbit's low point and the Ship OS
  arrow gives the same burns (F flies them).
- **Stars** burn the hull inside 2 R and kill you at the surface. **Gas giants** have no
  surface. From 1.8 R down to 1.35 R lies the helium layer, a drag-free haze drawn as a
  half-opaque band. Inside 1.35 R the clouds slow you down (drag 0.06 at the tops, rising
  to 0.56 a day at 1 R), burn the hull without a scoop, and crush you below 1 R.
- **Rocks**: damage = 0.0018 × mass × speed². At 30/day a bump is nothing; at 400/day a
  small rock can kill a scout. Collisions are swept, so fast ships can't tunnel through.
  Match speed with a rock and hold E to mine it.
- **Time warp**: 4× inside star systems (or near any world), 16× between stars, 64× in
  the void. Thrusting or borrowing caps it at 4×. A rock on a collision course that your
  deflector can't cover drops warp to 1×.

## Survival

| | Rule |
|---|---|
| **Rations** | Inside a star's heliosphere, the ship's solar recyclers feed you for free. In deep space (between stars, the void, rogue worlds) you eat 0.1 a day, less with a recycler; a garden grows food everywhere. At 0 you have 40 days before you starve. |
| **Radiation** | Dose per day: 0.004 inside a heliosphere (+0.05 at blue Ilun), 0.012 between the stars, **0.18 in the Long Dark**, **1.0 in the galaxies' rim belts**. Shielding blocks part of it. Landed, it heals (0.12/day, or 0.6/day at a hub or depot). 100% kills. |
| **Hull** | Crashes, rocks, star heat, gas-giant clouds. Patch it with plates. |
| **Fuel** | No fuel means drifting. The pause menu offers a salvage tow to the nearest world you've visited: it costs 40% of your cargo and 150+ days. |

## Robots and depots

A **robot probe** (built at a Robot workshop) launches from the star map, from wherever
you are. It flies at 320 units/day to the world you picked, lands, and spends 60 days building a
**depot**. From then on the depot makes fuel (0.7/day, with ice) and rations (0.08/day, with
carbon), up to 500 fuel and 120 rations. Land there and press E at the depot to refuel and
restock. Its shelter heals radiation like a hub. Rogue worlds have only a few deposits, so
probes sent early are what make the slow route work.

## Getting home: the three routes

`npm run check` verifies these numbers on every build. The planner's estimate: launch from
Harbor, burn out of Lastlight's well to the fastest cruise that still leaves fuel to brake into
Sol's well and land on Earth, fly a straight line, and add the days the engine needs to speed
up and brake.

| Build | Route | Trip | Rations left | Dose | Result |
|---|---|---|---|---|---|
| Starter scout | Harbor → Earth | 2,593 days | runs out | 551% | **no** |
| Chem II + Tank III | Harbor → Earth | 653 days | runs out | 139% | **no** |
| Chem II + Tank IV + Pantry + Water jacket (the old Mirr-only shortcut) | Harbor → Earth | 667 days | runs out | 99% | **no** |
| Lattice sprinter (lattice, tank III, deep radar, deflector, water jacket, plated hull) | Harbor → Earth | 143 days | 16 | 21% | **yes** |
| Fusion runner (fusion, tank IV, radar, pantry II, recycler, laminate, armoured hull) | Harbor → Earth | 304 days | 89 | 29% | **yes** |
| Slow ark (chem II, tank IV, ark hold, closed loop, orchard deck, laminate, armoured hull) | direct | 1,322 days | 180 | 126% | **no** |
| Slow ark | Harbor → Wanderer → Hollow → Ember → Earth, resting at depots | about 1,313 days of flying | 180 | ≤ 39% per leg | **yes** |

The ark also needs its stops for fuel: with about 210 Δv it can speed up, brake and land only
once per tank.

**No shortcut.** Tank IV and Laminate each need 2 fuel rods (uranium and an Enricher). The
check also tries every build of engine, tank, pantry, recycler, garden, shield, deflector and
sensors (20,736 of them), launched at 32 points of Harbor's orbit: none built without uranium,
helium-3 or crystal reaches Earth directly. Without the rods, a Chem II ship with Tank IV, or
with Tank III and Laminate launched while Harbor's orbit carries it toward Earth, would cross
from Mirr's and Kael's common materials alone.

## Guidance

The prompt at the bottom says exactly what E does where you stand ("E refuel +120 & restock +30
rations from the robot depot", "E Smelter: craft Alloy plates · works from anywhere on Tovan
with C"). E at a machine opens the craft menu with its recipes highlighted. Green numbers next
to C, U and B (and on the panel tabs) count what you can craft, install or build right now.

The objective line in the top left walks you through the first hour and then points at the
long goals: mine ice → craft fuel → found a base → build an extractor → launch → land on
Tovan → make circuits → install an upgrade → read the planner for Earth → make fuel rods
→ reach Lastlight → cross the Long Dark → land on Earth.

## Ideas not built (yet)

- Planet rotation and day/night on the surface tied to the real star direction.
- Hostile weather on the surface (heat on volcanic worlds, storms).
- Robot probes that ferry materials between your bases.
