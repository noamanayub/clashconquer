# Frontend and game client

## Application structure

Use React/TypeScript/Vite with Tailwind as requested. Build shared Button, Dialog, FormField, StatusNotice, ItemSlot, StatBar and ScreenLayout components. Keep browser routing and service adapters separate from scene entities. Check compatible dependency versions at foundation; this is a proposed stack, not an installed package inventory.

React owns screens, connection status, inventory panels and low-frequency HUD changes. The frame loop owns transforms, animation mixers, camera smoothing and interpolated snapshots via stable refs/stores. Avoid React state updates for every entity on every frame. Dispose scene resources and subscriptions when leaving a room.

Phase 1 uses `/play` for authenticated local exploration. The session-addressed realtime route below is phase-2 work. See [local implementation](../implementation/phase-01.md).

## Screens and state

| Route/state | Content | Server source |
|---|---|---|
| `/` | Launch, requirements, play CTA, loading errors | Public asset/version manifest |
| `/login`, `/register` | Forms and validation | Auth API |
| `/dashboard` | Character summary, mode selection, friends, recent results | Profile/history APIs |
| `/character`, `/settings` | Appearance preview, preferences, bindings | Character/preferences APIs |
| `/rooms`, `/rooms/:id` | Create/join, invitation, lobby, ready status | Room APIs and LobbyState |
| `/play/:sessionId` | World, arena transition, survival, spectator, results | Authenticated realtime session |

The server location state selects the rendered scene. A URL alone never authorizes arena or spectator entry. Inventory/equipment overlays derive from a versioned server snapshot; show pending mutations and retain keyboard focus on failure. Route guards handle expired cookies without losing a safe return destination.

## Input and camera

Use a centralized action map with world, arena and UI contexts. World: WASD, mouse orbit/pointer lock, Shift sprint, Space jump, E interact, I inventory, F challenge, click attack/block, Q/R abilities, Esc settings. Arena: A/D move, W jump, S crouch (phase 6), J punch, K kick, L block, Shift dodge, Q/R abilities; support rebinding without duplicate bindings in a context. Switching contexts flushes held keys and buffered actions. Chat/forms suppress gameplay input. Blur releases held inputs and shows reconnect/paused-input status, without stopping server time.

Third-person camera collision prevents clipping; arena camera follows both fighters and clamps zoom to show bounds. Transition preloads the arena, acknowledges readiness, then switches only on committed location revision. Reduced motion removes camera swoop, shake and flashes but preserves readable hit feedback.

## Visual system and accessibility

Use #0A0A0A background, #222222 panels, #FFFFFF text, #FF6A00 actions and #E53935 damage/health. Show health numbers and rarity names, not color alone. Build HUD overlays with semantic DOM controls; canvas is not the only way to operate menus. Maintain focus return, visible focus, labelled fields, keyboard inventory and dialog Escape. Orange buttons use dark text; test contrast rather than assuming white text passes.

Menus adapt at desktop 1440px, tablet 768px and mobile 390px without horizontal overflow. Desktop keyboard/mouse gameplay is the supported MVP; touch gameplay requires later explicit control work. Mobile can use menus and receives a clear gameplay support notice. No implied mobile combat support from responsive menus.

## Loading and performance

Separate authentication, manifest download, model loading and room join states. Give retry/cancel actions for each recoverable failure. Handle WebGL unavailable/context loss with a recovery screen and current session status. Begin with one map/rig, compressed textures and instanced props; profile before adding effects. Continuous rendering suits live play; use demand rendering for idle previews where safe. See [R3F performance guidance](https://r3f.docs.pmnd.rs/advanced/scaling-performance).

## Acceptance

Keyboard-only user can log in, join, equip and accept a duel; pointer lock exits safely. Refresh during a transition consults server session location. Opening settings never freezes a private match. Screen changes release old physics/render/audio resources; inventory state cannot flash public items inside a private match.
