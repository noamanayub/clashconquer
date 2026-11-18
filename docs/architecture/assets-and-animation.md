# Assets and animation pipeline

## Minimum content

| Milestone | Assets | Requirements |
|---|---|---|
| Foundation | One humanoid rig, authored ground, rocks/trees, neutral lighting, UI icons | Third-person silhouette readable at gameplay distance; matching server colliders |
| Core systems | Wood/stone/iron nodes, sword, chest armor, potion; inventory icons | Stable item IDs, hand/socket alignment, visible interaction state |
| Arena | One bounded arena; idle/walk/run/jump/punch/kick/block/dodge/hit/KO/victory clips; impact sounds | Consistent rig, server-aligned attack frames, no visual drift into illegal positions |
| Survival | Lobby state art, spectator labels, elimination/winner cues | Clear active versus eliminated state independent of color |
| Expansion | Five elemental effect sets, weapon families, armor slots, villages/caves/rivers, day/night | Reuse rig/materials; validate navigation and effect budgets per content version |

Produce original Blender assets or use explicitly licensed assets; retain author, license and source in an asset manifest. No reference-game models, names, animations or music are imported by this documentation task.

## Build process

Export glTF/GLB in meters with Y up, consistent forward axis and named attachment sockets. Apply transforms, bake clips, strip unused meshes and test scale/collision before integration. Use separate simplified collider geometry; never generate gameplay hitboxes from animated render triangles. Record sockets and hurtbox primitives in content data. Prefer in-place attack clips with server-controlled displacement. Footstep/swing/impact effects follow server action phase and confirmed hit, not speculative local damage.

Publish immutable versioned URLs and content hashes through S3-compatible storage/CDN. Manifest identifies rig compatibility, model/texture/audio dependencies, collision version and animation IDs. Clients and server agree on gameplay content version at admission. Reject missing essential collision/move content; optional cosmetic failure falls back to default appearance.

## Proposed budgets and validation

Initial desktop target: map initial compressed download ≤25 MB, critical arena increment ≤8 MB, one character LOD0 ≤20k triangles, 1024px default character textures, repeated props instanced. These are project budgets, not benchmark results. Measure draw calls/GPU time and reduce budgets if baseline devices fail. Use distance LOD and capped shadows/particles. Preload arena assets before ready, with a 10s handshake timeout; slow asset delivery rolls back transfer safely.

Check every clip's start/active/recovery against debug server frame overlays. Verify hit reactions on both facing directions, equipped weapons do not create extra hit reach, death animation cannot delay elimination, and reduced motion suppresses shake/flash without suppressing gameplay cues. Test texture transparency, GLB memory disposal, WebGL context recovery and arena entry after cache invalidation.

## Engine reference

[Rapier JavaScript getting started](https://rapier.rs/docs/user_guides/javascript/getting_started_js/) establishes asynchronous WASM initialization. Await initialization on client and server before admitting gameplay; expose a meaningful loading/failure state. It does not establish cross-platform replay determinism for this game's implementation.
