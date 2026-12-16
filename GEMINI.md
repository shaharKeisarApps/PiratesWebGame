# GEMINI.md — Architectural Rules & Standards for "שודדי הארכיפלג" (Corsairs of the Archipelago)

> **Prime Directive:** Every architectural, 3D rendering, audio, networking, and localization decision in this repository MUST adhere to these rules. No shortcuts, no flat 2D placeholders, no English UI leaks.

---

## 1. Project Identity & Dual-Screen Topology
- **Game Title:** שודדי הארכיפלג (*Corsairs of the Archipelago*)
- **Creative Direction:** 3D browser party game inspired by *Anno 1800*, *Sea of Thieves*, *Ikariam*, and *Munchkin*.
- **Player Count:** 3 to 6 players (plus Host TV display).
- **Monorepo Structure:**
  - `apps/server` — Authoritative Node.js + TypeScript + Socket.io 20Hz simulation server.
  - `apps/web` — React + TypeScript + Tailwind CSS + Motion + Three.js (`three`) + ZzFX frontend serving both `/tv` and `/play`.
  - `packages/shared` — Shared deterministic types, Socket.io event contracts, game constants, card definitions, captain definitions, and Hebrew localization strings.
- **Dual-Screen Routes:**
  - `/tv` — Shared cinematic 3D viewport (16:9 TV/monitor, 60fps Three.js WebGL2 canvas, QR code + 4-letter Room Code, dynamic Titles Leaderboard, Captain's Log, Bullet-Time overlays, ZzFX audio engine). Never requires touch input from players.
  - `/play` — Mobile-first portrait touch controller (`100dvh`, `touch-action: none` on radar, `navigator.vibrate` haptics, 4-tab drawer, live mini-radar waypoint steering, Chaos Card hand with Motion spring physics, trade/build triggers).

---

## 2. 3D Rendering & Visual Architecture (Three.js)
- **Strict Engine Rule:** All ocean, island, ship, projectile, weather, fortification, and VFX rendering on `/tv` MUST use **Three.js (`three`) WebGL** with stylized *Sea of Thieves* / *Anno 1800* 3D aesthetics.
  - **FORBIDDEN:** Flat 2D HTML5 `<canvas>` primitives, hex grids, square tilemaps, or static board-game layouts.
  - **REQUIRED:** Custom GLSL Gerstner-wave ocean shader (Fresnel reflections, depth-based turquoise-to-abyssal coloring, shoreline/wake foam), procedural 3D ship & island meshes with vertex/PBR materials, cinematic camera controller (smooth framing, directional camera shake, Bullet-Time slow-mo drift), and pooled 3D particle systems.
- **Living 3D Ocean & Atmosphere:**
  - Multi-layered turquoise-to-abyssal 3D ocean with animated vertex wave displacement, drifting 3D cloud shadows, swimming fish silhouettes, circling seagulls, and dynamic **Day-to-Dusk lighting cycle** (directional sun/moon light, hemisphere ambient, and glowing point-light ship lanterns + harbor torches at dusk).
  - **Wind System:** Global/regional wind vectors rendered as animated 3D flowing wind ribbons; ships sailing downwind receive a **+25% speed boost**.
- **Detailed 3D Multi-Part Ships & Progressive Damage:**
  - Procedural 3D ship assemblies: wooden hull, deck planks, broadside cannons, faction-colored billowing sails (vertex-animated), fluttering pennant, 3D V-shaped foam wakes, and dynamic pitch/roll/banking physics on waves and turns.
  - Progressive damage states: scorched hull/deck tinting, tattered sails, and rising 3D black smoke particle plumes when `hp < maxHp * 0.5`.
  - Sinking sequence: ship tilts, submerges beneath expanding 3D foam rings, and spawns bobbing 3D **ארגזי שלל (Loot Crates)**.
- **Visceral 3D Naval Combat & Juice:**
  - Broadside volleys: 3–5 arcing 3D cannonballs with muzzle flash light bursts, lingering smoke rings, tall 3D water geyser splashes on misses, fiery explosions on hits.
  - **Hitstop (2-frame / ~33ms simulation-render freeze)** + directional **3D Camera Shake** + projected 3D-to-screen floating Hebrew combat text (`"-35 פגיעה!"`, `"קריטי!"`, `"חסום!"`).
- **Ikariam-Style 3D Island Construction & Blockades:**
  - Organic sculpted 3D archipelago islands (outer shallow reef, wet/dry sand beaches, lush cliff tops, swaying 3D palm trees, 4 resource nodes: **עץ, ברזל, רום, זהב**).
  - Upgrades trigger 3D dust-cloud construction bursts and physically alter the island mesh in real time:
    - **חומת אבן (Stone Sea Wall):** Segmented 3D shoreline stone walls that absorb cannon damage before breaching.
    - **מגדל תותחים (Coastal Cannon Tower):** 3D cliffside watchtower with a rotating turret that auto-tracks and fires at hostile ships in range.
    - **נמל ומנסרה משודרגים:** Extending 3D wooden piers, moored supply boats, spinning waterwheels.
  - **מצור ימי (Naval Blockade):** Circling an enemy island deploys a ring of bobbing red 3D blockade buoys, siphoning 50% of its resource output while exchanging fire with coastal towers.

---

## 3. Authoritative Backend & Networking Rules
- **Multi-Room & Auto-Admin Ownership:**
  - Server supports multiple isolated concurrent rooms keyed by 4-letter Room Code (ready for both local Wi-Fi hosting and future cloud deployment).
  - **Auto-Admin:** Whoever creates the game room (or the first player to claim/create the room) is automatically assigned `isAdmin: true`, persisted across reconnects via `sessionToken`. Only the Room Admin can toggle expansions, start the match, or reset the room.
  - **Local Wi-Fi QR Auto-Detection:** When running locally, the server detects the host's LAN IPv4 address so the `/tv` QR code points phones directly to `http://<LAN-IP>:<PORT>/play?room=XXXX`.
- **20Hz Authoritative Tick:** Server runs a fixed `50ms` (`20Hz`) simulation loop per active room. Clients NEVER compute authoritative damage, resource yields, or win conditions.
- **Client Interpolation:** `/tv` interpolates 3D entity transforms (position, yaw, pitch/roll) between server snapshots for locked 60fps rendering.
- **Bullet-Time Interrupt Stack:**
  - When a naval battle erupts, a walled island is assaulted, or two rivals finalize a trade, the server transitions the room into `INTERRUPT_BULLET_TIME` (slow-motion `0.15x` simulation time scale on `/tv` + 7-second countdown).
  - Every player's phone vibrates and highlights playable Chaos Cards.
  - Playing a card pushes onto the **LIFO Interrupt Stack**, broadcasts the card reveal to `/tv`, and resets the countdown to `4.0s` so rivals can counter.
  - When the timer hits `0`, the stack resolves LIFO, effects apply, and normal `1.0x` simulation resumes.
- **Session Persistence & Reconnection:**
  - `/play` generates/stores a `sessionToken` in `localStorage` keyed by `roomCode`.
  - Refreshing or temporarily disconnecting a phone seamlessly rebinds the socket to the existing Captain, ship, hand, and resources without disrupting the match.

---

## 4. Game Design, Expansions & Win Condition
- **Lobby Live Playground:** Joined players immediately spawn in a 3D practice sloop on `/tv` and can steer + fire cannons in a mini-arena while waiting for others (zero-text onboarding).
- **Host Expansion Toggles (Both OFF by default):**
  1. **הרחבת קפטנים אגדיים (Asymmetric Captains):** 6 captains, 1 passive perk each:
     - *המבריח* (The Smuggler)
     - *אדמירל הברזל* (The Iron Admiral)
     - *מכשפת הים* (The Sea Witch)
     - *מלכת הנמלים* (The Port Queen)
     - *שודד העל* (The Arch-Pirate)
     - *הנווט המטורף* (The Mad Navigator)
  2. **הרחבת כאוס מוחלט (Advanced Munchkin Deck):** Adds *קראקן רעב* (3D animated tentacles erupt into an active PvP fight), *מחלת ים* (-2 combat curse), *חילופי חביות* (turns traded Gold into ballast), *מפת אוצר מזויפת* (steers rival ship into a storm).
- **Base Chaos Cards (6 Cards):**
  - *אבק שריפה רטוב* (Wet Gunpowder)
  - *תגבורת רום* (Rum Reinforcement)
  - *רוח גבית* (Tailwind)
  - *מס מלכותי* (Royal Tax)
  - *מארב מבריחים* (Smuggler Ambush)
  - *ברכת נפטון* (Neptune's Blessing)
- **Dynamic Catan-Style Titles (+2 נקודות תהילה each, live on `/tv`):**
  - **אימת הימים** — Most ship kills.
  - **שליט הארכיפלג** — Most controlled/blockaded islands.
  - **אדריכל המבצרים** — Most upgraded ports/walls/towers.
- **Victory Condition:** First Captain to **12 נקודות תהילה (Infamy Points)** wins, triggering `/tv` 3D fireworks, trophy ceremony, and match stats.

---

## 5. Audio (ZzFX) & Localization (Hebrew RTL)
- **Procedural Audio (`ZzFX`):** `/tv` synthesizes all SFX procedurally via Web Audio API (unlocked on first host interaction, with a persistent mute toggle): cannon blasts, ocean ambient wash, coin clinks, construction hammering, ship bells, Kraken roar, card reveal sting, victory fanfare.
- **100% Hebrew RTL:**
  - Root HTML uses `lang="he" dir="rtl"`.
  - All player-facing UI, cards, captain names, Captain's Log entries, floating combat text, and tutorials MUST be in natural, witty Hebrew.
  - Never use raw English placeholders in any rendered component.
