# Human and zombie damage effects

**Proposed client design · 13 December 2026 · baseline `main` at `ef8bcfb2`**

## What the player should see

A running pedestrian flinches on one side, misses a step, then catches their balance. A torn shirt darkens around the tear as they move. When they fall, the stain stays on the same fold through the change to ragdoll motion. Their shoulder leaves a short smear on the pavement. The pool grows where they finally come to rest. A passing shoe picks up a print that fades over the next few steps.

Repeat the scene with an infected pedestrian in the same shirt. The shoulder snaps back, the head lags, and the body continues its existing stride. The fabric splits over older damage. Dark, heavy drops break apart on the pavement. If the infected begins dragging itself, the trail breaks wherever the body loses contact. A healthy Mire crawling beside it leaves clean pavement.

In the severe-damage scene, a torn opening reveals the organs underneath. As the body rolls, a loop of intestine slides out, catches against the hip and settles on the pavement. An infected crawler pulls the exposed tissue behind it in short, uneven movements. The folds collect against the body when it stops. The player can follow the motion from the original opening to the final resting place.

**First playable review**

Show both characters side by side at normal third-person distance in daylight, then replay at 2 m under side lighting. Capture the moment of impact, the settling pose and the aftermath. The viewer should be able to identify the affected side, tell the two reactions apart with sound muted, and follow the same injury through the fall. Solve this before increasing horde detail.

All values below are proposed starting targets unless explicitly marked as existing. Durations describe game presentation. The design leaves combat rules and saved game data unchanged.

[Settings](#3-settings-and-effect-ownership) · [Event handling](#4-from-snapshot-to-visible-injury) · [Art and motion](#5-art-motion-and-sound) · [Organ spillage](#e-organ-exposure-and-spillage) · [World effects](#6-blood-in-the-world) · [Budgets](#7-performance-and-assets) · [Build order](#8-build-order-and-acceptance)

## 1. Decisions and scope

1. **D1 · Keep the simulation authoritative.** Use the current server events, health, movement, death, crawling, infection and sever flags. Local animation and effects must leave controls, collision, targeting, bite timing, scoring, AI and network traffic unchanged. This permits different content settings in one room.
2. **D2 · Spend detail where the player looks.** Make the reaction and stain readable at ordinary play distance. Reserve actual depth, loose edges and individual drops for nearby visible bodies. This keeps a crowd affordable.
3. **D3 · Give each injury a history.** A single record drives the visible opening, fabric stain, drips and transfer. When detail changes, redraw from the same record while it is retained. Otherwise injuries move or heal as the camera moves.
4. **D4 · Distinguish infection from injury.** Decay is a baseline appearance. Recent damage adds a separate layer. Specialist silhouettes, attack cues and HUD indicators must remain readable in every setting.
5. **D5 · Make persistence local and bounded.** Marks can outlive the body. They expire, yield to pool limits and disappear with their supporting object or world. A new connection starts clean. This avoids syncing cosmetic debris.
6. **D6 · Keep Full as the default.** Extreme requires an explicit selection. Graphics quality limits cost independently. A lower content choice always wins over visual detail.
7. **D7 · Treat internal organs as part of the body.** Full includes visible spillage for severe injuries on supported models. Extreme adds more motion, volume and limited detached pieces. Gravity, contact and the same wound record drive the result. This keeps the opening and the material coming through it connected.

**Non-goals.** No new damage calculations, bleeding penalties, controllable mutilation, new hit zones, changes to the server tick or protocol, full fluid simulation, persistent forensic history, new weather system or redesign of animal damage. Retain existing melee, falls, burns, crush, animal and explosion behavior except for consistent content filtering and shared effect cleanup.

**Terms.** A *body* is a rendered player or pedestrian, including an infected pedestrian. A *life* lasts from spawn to removal or respawn, including the corpse. A *rig* is one loaded model and skeleton for that life. A *wound* is one localized visual injury. A *receiver* owns the surface that can hold a mark. A *pool* is a blood deposit on a surface. A *cap* limits active resources. All distances are metres, positions are world-space unless specified, time is in seconds unless stated.

## 2. Existing features to retain

Paths below are relative to [the client source](../packages/client/src/). Extend existing owners before introducing new systems.

| Owner | Current behavior | Required change |
| --- | --- | --- |
| [main.ts](../packages/client/src/main.ts), [shared codec](../packages/shared/src/net/codec.ts) | Snapshot events, grouping of clustered hits, seated and corpse branches | Route effects through one content policy and one intake per snapshot. Keep ordinary game feedback independent. |
| [wounds.ts](../packages/client/src/wounds.ts) | Rig placement, bone-attached planes, drips, large wound grouping | Add persistent local coordinates, surface type, progression and close geometry. |
| [gore.ts](../packages/client/src/gore.ts), [fx.ts](../packages/client/src/fx.ts) | Instanced marks, wall runs, falling drops, pools with edge checks and spray | Add aging, contact lookup, receiver checks and material response. |
| [ragdolls](../packages/client/src/ragdoll/), [dismember.ts](../packages/client/src/dismember.ts) | Physical falls, visible parts, detached pieces, stump effects | Keep the ragdoll registry as the sole owner for missing parts. Add pose handoff and remove conflicting attachments. |
| [pedestrians-view.ts](../packages/client/src/pedestrians-view.ts), [infected.ts](../packages/client/src/infected.ts), [zombie-hits.ts](../packages/client/src/zombie-hits.ts) | Conversion, infected materials and roles, crawling, independent hit flash | Add per-life damage layers and protect role cues. |
| [car-glass-view.ts](../packages/client/src/car-glass-view.ts), [wetness.ts](../packages/client/src/wetness.ts) | Vehicle-local glass and trim marks, swimming material changes | Filter cabin blood explicitly. Compose wet and stained appearance without changing other avatars. |

## 3. Settings and effect ownership

Add a **Gore** selector in [home settings](../packages/client/src/home.ts) with a short description for each option. Use the existing `gore` storage key. A valid `?gore=off|reduced|full|extreme` overrides storage for that launch only. Show the override, leave the saved preference untouched and make the selector read-only while overridden. Ignore invalid values. If storage is blocked, keep the current selection in memory through room entry. Default to Full if there is no valid choice. Auto graphics resolves to a concrete quality tier before applying the table in §7. Apply at world creation. Match the home screen on touch and keyboard. No live switching during a session in this version.

| Setting | What is visible | Added audio |
| --- | --- | --- |
| Off | Ordinary motion, intact silhouettes, existing non-graphic infected styling, hit feedback and glass damage. No blood, wounds, visible organs, exposed tissue or detached parts. | None |
| Reduced | Brief restrained spray and ground marks using existing Reduced caps. No wall or cabin blood, body wounds, transfer, anatomical damage or severing visuals. | Muted impact only |
| Full | Localized wounds, torn fabric, existing cuts, exposed organs and attached spillage on supported rigs, distinct infection damage, pools and tracks where tier permits | Contact, fabric, impact, voice and environmental layers |
| Extreme | Full plus larger spills, loose organ pieces, close moving fragments, secondary contact marks and longer residue on supported tiers | Same voice budget as Full |

**One policy.** Resolve a typed capability table once in `gore.ts`. Pass it to each producer, including legacy full-only branches, so Extreme inherits all Full behavior. Map Extreme to Full for legacy three-level consumers such as animal effects. Keep normal ragdolls, HUD, game sounds and non-blood glass cracks active. Run driver motion independently of spray. Keep crawl movement with an intact model when graphic cuts are hidden. The additive recoil in §5B is ordinary motion available in all settings. Skip clutching an injury, facial distress and post-death twitches below Full. Reserve detached-piece twitches for Extreme. Both Off and Reduced disable all internal organ assets, motion, marks and sounds.

Audit both production and debug entry points. In particular, `CarGlassView.sync` processes seated hits and windscreen tears separately from `Gore`. Gate its blood writes and preserve cracks and shards. Filter explicit wound overlays on infected skins below Full while preserving their pallor, outfits and role markings. Include driver beheading, crawler cuts, crush and fall effects in the same audit. In Off, skip loading the new gore assets and skip registering emission or transfer work. Never hide a fully simulated graphic effect behind an opacity of zero as the only control.

## 4. From snapshot to visible injury

### Intake and ordering

1. After accepting a snapshot, process its `shots` once in received order. Use a local connection generation, snapshot tick and original array index as the event key. Reject duplicates and stale snapshots using the connection's snapshot ordering. Reset the cursor and local effect history on reconnect. Treat the first snapshot of each connection as a baseline for the new effects. Apply current state, suppress historical bursts and audio, then consume events beginning with the next snapshot. Preserve existing glass state reconstruction. Never deduplicate by position alone. For repeatable art variation seed the shared RNG helper from tick, index, shooter and target. Keep connection generation out of the seed.
2. Resolve the body against the snapshot. Use existing `p<id>` for players and `n<id>` for pedestrians. Route `d<id>` to the existing animal path. An unknown ID must never implicitly select a player. Classify infected via the pedestrian view's `look >= ZOMBIE_LOOK` convention, including converted civilians. Use the role feed for specialist details.
3. Group only eligible torso entries using the existing `MESS_PELLETS` and `MESS_RANGE` test per snapshot, shooter and target. Use the group's first index as its key and the averaged point. Consume those indices once for the wound, spray and sound. Preserve separate limb and head entries from the same pair. Keep raw events intact for game feedback, car glass tracing and authoritative cut flags. Process each actual cut once per part and life. Use the existing dismemberment queue for a cut awaiting a limp model. A missing zone is the codec's torso default. Honor the separate head flag.
4. A seated hit stays inside the cabin. With a known occupant allow an attached injury, suppress world drops, pools and footprints while seated, and use the existing seated reaction. A seated traffic driver with target zero uses the cabin and driver paths only. Never look for a corpse behind that seat. For unseated zero-target events retain the existing animal precedence, then allow `traceDead` for an already visible corpse. Add local marks or existing corpse cuts only. Never replay a living reaction, death cue or reward.
5. Bind each eligible hit to the current life. Resolve the patch against the posed rig with `placeHit`, excluding missing parts. If unavailable, keep at most one pending group per body for 250 ms, newest first. Show the permitted world effect once immediately. Retry **only** the attachment, on the same life, while the original surface can still be resolved. Drop it on timeout, ambiguous placement or reuse. Never snap a stale mark onto a new model. A rejected or evicted group cannot replay its transient effects.
6. Sample animated contacts after the relevant pose has settled for the frame. For limp bodies sample after the existing physics step. Update wound origins, surface contacts and material ages, then render. Queue immutable contact samples if the current frame order requires a one-frame delay. Never step a ragdoll twice. A transition to death cancels flinches and starts the existing fall from the last valid posed skeleton.

Advance visual ages from nonnegative client frame deltas once per live update. Freeze them during a paused photo view. Kill-camera playback may sample existing marks without rewinding them. Suppress new transfer and replayed effects while sampling historical poses. Clear contact history before returning to live poses. Cosmetic time never feeds shared simulation.

### State and lifetime

| Record | Owner and minimum data | Removal and fallback |
| --- | --- | --- |
| Life | A client coordinator created by `main.ts`, keyed by world generation, body key and increasing local life number. Track actor class, last alive state, model generation and injury slots. | Invalidate on removal, dead-to-living transition, world reset or identity reuse. A same-life model reload invalidates rig references only. |
| Wound | `Wounds` owns stable wound ID, life, part, bind-space anchor and normal, tissue or fabric mask, variant seed, stage, first and last hit times, stain amount and drip state. | Survives falling and getting up. Rebind only to a compatible rig on the same life. On cut retire affected patches and emitters before attaching the stump. |
| Organ spill | New client module `viscera.ts` owns one assembly per eligible life. Reference its wound ID, rig generation, authored sockets, state, seed and last valid contact. | Invalidate on source loss. Release geometry on range exit. Preserve progression and one-time release flags on the life. See §5E. |
| Contact | Client transfer module owns carrier key plus life or vehicle generation, contact point, last valid support, carried amount and remaining travel. | Clear on invalid support, teleport, immersion, despawn or reset. Never bridge a gap with a continuous trail. |
| Surface mark | `Gore` owns ID, receiver generation, local point and normal, bounds, creation time, wetness, tint, remaining lifetime and optional source ID. Cabin marks stay in `CarGlassView`. | Detach a settled mark from a removed source. Retire on missing support, receiver reset, expiry or eviction. Remove contact lookup entries in the same operation. |

Replace the single-purpose `ragdolls.onReset` callback with coordinated cleanup. On a new snapshot update life identity before dispatching effects. On removal release per-life data even if no rig was loaded. Use a world-wide increasing counter so recycling a numeric ID cannot revive an old pending record. Distinguish rig teardown from a new life using snapshot identity before rebinding. On a human-to-infected turn with continuous identity, retain compatible stains, discard human reaction/audio and reclassify future effects. If respawn and conversion are ambiguous, clear the old life. On a confirmed round or map reset, clear local history even when the underlying connection stays open. A fresh join can display current crawl and skin state without reconstructing unseen wounds.

Use stable source IDs for body, wound and stump pools. Current ranked wound keys such as `key~0` can point to different injuries after sorting. Rank only for admission. Keep a per-source deposited flag so an expired or recycled pool cannot respawn every frame under a stationary corpse. A new deposit requires a new eligible wound or a new settling episode after moving at least 0.5 m. A wound rejected by capacity leaves no live emitter. An evicted pool never removes the wound. Burned bodies keep the existing ground bleed exclusion.

On world disposal cancel pending loads, stop owned sounds, release attachments and per-instance resources, clear all indices and counters, then release shared assets once. Guard asynchronous completions by world, life and model generation.

## 5. Art, motion and sound

### A. One evolving wound

- **First contact.** Brief irregular spray followed by a stable dark center, broken edge and a narrow wet rim. Fabric frays along its weave. Skin has a soft irregular border. Use the existing normal and part anchor for initial placement. A default mark must not read as a perfect circle.
- **Close view.** Project a small pre-authored patch onto a compatible skinned region, carrying its bone weights. Use a local coverage mask to suppress the underlying surface inside the opening and a shallow recessed mesh with a separate rim. Test front and grazing angles. For missing masks, loose hair, seams or unsupported rigs use a conforming normal-mapped mark. Never expose a transparent hole through the entire character.
- **Progression.** A second eligible group on the same part within 0.06 m in bind space, with normal dot product above 0.6, advances stage 1 to 2. The next advances to 3. Select nearest, then oldest ID on ties. A grouped large hit starts at stage 2 or advances a matching wound by one stage with a minimum result of stage 2. Above stage 3 refresh wetness without stacking geometry. Keep opposite surfaces separate. Stage 2 widens and tears the rim. Stage 3 exposes an irregular recessed layer with loose cloth. Full uses a fixed edge around the opening. Extreme may move that edge. Organ motion is separate and follows §5E.
- **Soaking.** Grow an asymmetric fabric stain to approximately twice the original patch width over 8 s. Skin collects short gravity-oriented runs. Bleed strength follows existing `BLEED_SECONDS` and `POUR_SECONDS` from the latest hit and death respectively. Stop at the end of each window. A corpse-only hit adds a short contact accent and a mark without restarting the death timer. Keep the stain until cleanup or washing. Fresh blood catches lighting. Dried material loses specular highlights. Preserve readable contrast on dark and light clothing.
- **Material ownership.** Keep the injury mask and its parameters per body. Shared infected materials and avatar atlases remain immutable. Compose appearance in the order base outfit, infection, injury, water wetness, burn override. Let `Wetness` own water darkening. Fade transferred stains and fabric saturation to zero over 5 s of continuous immersion, pause spread underwater, and retain tears and underlying injuries. Resume only remaining bleed time on exit. Drying must never restore a washed-off stain.

### B. Two kinds of motion

| Moment | Human | Infected |
| --- | --- | --- |
| First 0–0.12 s | Local shoulder, torso or hip recoil, brief facial tension if supported | Local snap with delayed head or arm follow-through |
| 0.12–0.65 s | Protective curl, planted recovery step or free hand moving toward the stain | Asymmetric recovery, residual twitch and continued existing gait |
| Falling | Carry forward momentum into the current ragdoll. Allow knees, shoulder and hips to settle against nearby colliders. | Uneven collapse, brief secondary motion on loose pieces |
| After rest | Relax. No repeated flinch or looping distress sound. | One damped twitch of a detached cosmetic piece within 0.6 s, then stillness |

Use additive local rotations over the base animation. Limit to one active reaction per body. Blend a new reaction toward the latest affected region instead of summing impulses. Preserve planted feet, the camera, root motion, player inputs, action timing and held-item alignment. Skip a protective gesture if either relevant hand is busy. Prioritize limp, seated, held, climbing, swimming, crawling and committed specialist poses over standing reactions. Allow a small local overlay only on free bones. The existing physics controller owns the fall and joint limits. Do not add a second whole-body shove. Test a wall, a curb, a bench and a car hood for support and settling.

### C. Progressive infected appearance

Choose one stable base per life. Newly converted civilians keep their outfit and start fresh. Other infected use a seeded three-way choice of fresh, mottled or heavily decayed. Preserve specialist colors and silhouettes. In Full and Extreme apply patchy peeling, torn clothes and old dark staining through authored masks. Keep baseline disease cues distinct from new wet marks.

In Full and Extreme, stage 3 supports local facial loss with exposed teeth, damaged chest fabric with visible rib detail and torn limb surfaces. Extreme adds a constrained loose jaw, tissue strips or a hanging limb section on supported assets. Use at most one compatible loose accessory per detailed body with one damped joint, no gameplay collider and no independent hit surface. An active organ spill takes this accessory slot and priority over a loose jaw or limb flap. Preserve the functional limb silhouette and the attachment point used by an active animation. An actual sever supersedes the loose piece. Remove it before the existing cut runs. Never show two copies of a part.

**Crawl exception.** [Mire spawns crawling](../packages/server/src/zombies.ts). A crawl flag alone at first sight cannot identify an injury. Until the [role baseline](../packages/server/src/infected-abilities.ts) arrives, show intact crawling. Remember known Mire identity for the life even after role removal. In Full and Extreme, use the existing lower-leg presentation once for a living non-Mire crawler when a previously upright infected starts crawling or a known non-Mire specialist crawls. Ordinary infected have no role row. For an already-crawling arrival without a row, absence alone cannot prove injury. Keep it intact unless a later observation supplies that evidence. This can understate an existing injury for late joiners, but avoids an irreversible cut on a delayed Mire update. Update the existing `pedView.legless` path to use this decision. Never run a second cutting path. Mire can acquire ordinary contact stains from an actual injury or pool. Its gait alone produces none.

### D. Audio

Route sounds through Game FX in the existing spatial mixer. Combine a short impact with a fabric or wet layer, then a separate body-on-surface sound on first substantial contact. Vary the voice by actor, with a human breath or cry versus an infected rasp. Use seeded alternates and suppress the previous sample when alternatives exist. Trigger a wet footfall only on a real transfer and a drip sound only on a landed drop. Use distance attenuation and existing indoor reverb on tiers that support it. Respect mute and preserve important gameplay cues.

In Reduced, use only the subdued impact accent. In Full and Extreme, allow one impact accent per actor per 100 ms, one vocalization per actor per 2 s, no more than two nearby drip sounds per second across the scene. Stop living vocals on death or conversion. Give distant drips and debris the lowest priority. Avoid re-triggering existing body-impact sounds for the same fall.

### E. Organ exposure and spillage

**Visual target.** The body has a finite, recognizable interior. Use actual modeled forms at close range. Include folded intestinal loops with varying diameter, a smooth stomach and a darker lobed liver, with thin connecting membranes and a recessed backing that closes the opening. In chest variants show lung tissue within the rib silhouette. Keep organ sets specific to the authored region. Choose one coherent arrangement per life. Avoid identical tubes, glossy plastic, rigid bouncing props or a shower of interchangeable red chunks.

| State | Entry | Presentation |
| --- | --- | --- |
| Covered | No compatible wound or only stage 1 | Ordinary surface damage. No visible organ mesh or solver. |
| Exposed | A stage 2 or higher wound overlaps a validated chest or abdomen opening | Reveal the matching recessed interior behind the torn skin and cloth. Exposed tissue moves with the skinned torso. Chest variants stop here. |
| Attached spill | A validated abdominal opening reaches stage 3, or a stage 2 abdominal opening is present at confirmed death | Extend the authored folds through the opening under gravity. Keep the root connected. A moving character can have a short hanging section. A fall, turn or crawl changes how much rests on the ground. |
| Partial release | Extreme only, on first supported ground contact of the spill after confirmed death | Release one modeled lobe or tissue section from its matching socket. Hide the attached copy in the same frame. Leave the remaining loops connected. |
| Rest | Contact points move below 0.03 m/s for 0.5 s | Sleep the motion and retain the visible pose. Wake connected pieces on renewed owner movement. Loss of support invalidates loose pieces. Never release a second copy. |

**Selection and continuity.** Use the [humanoid rig](../packages/client/src/ragdoll/rig.ts) part names `chest` and `abdomen` plus an authored opening mask. A generic torso event, missing attachment or unrelated wound cannot create a spill on its own. Prefer the first spill-eligible abdominal site over an exposure-only site, then lock to that wound. Resolve ties in original event order. Record the highest attained anatomical state for that site independently of sleep, distance and residency. When the wound leaves its slot, retire the site. Leave the release flag on the life even if a new wound later qualifies. A corpse can progress visually but never repeat a release. A corpse already at rest that newly qualifies uses the current support sample as its first contact. Never infer a new cut or change life state from this effect.

**Human and infected variants.** Human interiors look fresh, slick at the folds and darker in shadow. Keep the bulk close to the opening while upright. Infected variants have dulled, mottled surfaces, stretched membranes and heavier dark residue. During a crawl, ground friction briefly holds a fold in place until tension pulls it forward. On a roll, the torso occludes and compresses the spill. Do not allow a rigid strand to pass through the pelvis, the street or the character's clothing.

**Motion.** In Full use one connected skinned assembly with a short constrained chain of up to six simulated points. Extreme permits up to two strands with twelve points total and the single loose piece. Anchor the root to the moving wound frame, keep segment lengths within 10% of rest and limit bending to the authored envelope. Use a 1/60 s local step, at most three steps per frame, damped motion and two constraint passes per step. Discard excess accumulated time. Resolve against the owner's simple rig volumes and cached support planes validated under §6. A new query uses the shared §7 allowance. On lost support, stalls over 0.25 s or impossible constraints, blend to the compact authored pose, discard velocity and resume only from a valid pose. Never write impulses to the body, vehicles or other characters.

**Contact and cleanup.** Feed at most one wet contact from the assembly into the existing drag-smear rule. Reuse the wound's wetness and drip budget. A loose piece can leave one landing mark and one low wet sound, subject to the normal limits. Use the existing sound budget and the shared splat capacity. No new pool source or recursive transfer. Keep the attached pose compact while seated, held, submerged or occluded by a supported vehicle panel. Suppress release in these poses. In water retire any loose piece and use the existing cloud instead of a ground mark. Resume the connected state on exit without replaying the transition.

**Fallback and retirement.** Low, distant or over-budget bodies retain a shaded representation of the matching opening and visible folds in the basic mark, without independent motion. Unvalidated rigs use §5A's ordinary wound fallback. A late asset load restores the current attached state, never a missed release. On first eligible post-death contact consume the release opportunity even if capacity is exhausted. If the actor lacks spill detail at the first supported post-death settle, mark the release skipped. A skipped release leaves the original tissue connected. Keep a released piece for up to 20 s or until source, receiver, detail residency or world loss, whichever comes first. Re-entry reconstructs the remaining connected tissue only. Erase all geometry and constraints on wound eviction, invalidating burn or crush substitution, identity change or disposal.

## 6. Blood in the world

### Motion and surface response

Combine a short backlit mist that dissipates within 0.25 s, gravity-driven droplets, a few heavier clots and a grounded splash. Human blood has a translucent crimson edge and darker center. Infected blood is darker red-brown with fewer fine particles and more irregular clumps. Neither should read as glowing paint or an opaque cloud. Only a limited subset of drops owns landing queries. Decorative mist never creates marks.

Keep the existing fixed-world `surfaceRay` and edge checks. [PhysicsWorld.surfaceRay](../packages/shared/src/physics.ts) returns distance and normal. Introduce a client receiver lookup for material, stable owner, transform and generation. Use explicit surface tags from resident world and vehicle views. For an unclassified stable surface use matte concrete. When support or ownership cannot be verified, skip the mark. Register dynamic surfaces only where their view exposes a stable local frame. Unregister on unload, rebuild, break or disposal.

| Receiver | Appearance and behavior |
| --- | --- |
| Asphalt | Rough irregular edges, broken highlights and a low dark center |
| Concrete | Wider matte feathering as it absorbs, muted reflected light |
| Sand | Soft dark patch, no mirror shine. Absorb within 5 s, then stop pickup. |
| Glass | Thin translucent streaks with short downward runs. Follow the pane and retire on shattering. |
| Fabric, skin | Use the body layer in §5A. Never place a static world decal on a person. |
| Painted vehicles, doors, furniture | Short smear in receiver-local space, clipped to the supported panel. Remove on replacement. |
| Wet pavement | Broaden and desaturate downhill within validated support. Activate only with an explicit wet-surface signal. |
| Open water | Brief expanding, drifting cloud via the existing water FX. Suppress ground pools and prints. A solid deck above water wins. |

### Pool growth, aging and removal

Keep existing size classes for body, wound and stump deposits. Grow from the first grounded contact once the body settles. Sample support around the perimeter, shorten blocked sectors and extend downhill by at most 25% of nominal radius. Use the existing edge clearance test as the outer limit. On Low, keep the existing circular footprint and support checks. Clamp overlap opacity. On Medium and High, schedule extra perimeter samples within the frame cap, retaining the smaller validated footprint until complete. Stop at curbs, walls and gaps. On Medium and High, overlapping wet patches on the same support with aligned normals and vertical separation under 0.04 m combine visually with a shared coverage mask. Preserve separate IDs, ages and expiry. No doubled shine or additive black seam. Do not join different floors.

| Age since deposit | Appearance on High / Extreme |
| --- | --- |
| 0–5 s | Wet center, reflective edge and rapid initial spread |
| 5–30 s | Slower irregular spread, nearby drops blend into the footprint |
| 30–120 s | Darkening center, wet edge shrinks |
| 120–300 s | Matte, thickening residue. No new transfer. |
| 300–420 s | Dried stain, fading to removal over the last 60 s |

Use one visual clock starting at deposit, including while a body is present. For shorter lifetimes `L`, sample the above table at `age × 420 / L`. Interpolate between rows. Pickup is allowed before visual age 120 s while the sampled area is wet. Sand also has its real-time 5 s cutoff. For Full and Extreme this clock replaces the current pool fade logic. Small splashes, prints and runs retain the existing tier fade and never outlive their receiver. Remove all deposits at their own expiry even if another patch overlaps. Reduced retains the existing simple fade.

### Transfer rules

Maintain a bounded spatial index of active wet pool footprints. At contact require a matching receiver, projected point inside visible coverage and height error at most 0.05 m. A pickup loads only the contacting foot, wheel, hand or body region. Test the visible mask after edge clipping. A moving vehicle may be a receiver for a splash and a carrier at each wheel. Only static supported pools supply wheel and sole pickup. Use the wettest eligible overlapping patch once. Transferred prints, secondary stains and tracks cannot refill another carrier. This prevents exponential spreading.

| Carrier | Trigger and deposit | Stop condition |
| --- | --- | --- |
| Foot | Use planted sole positions, alternating sides. If unavailable, reuse [stride timing](../packages/client/src/audio/footsteps.ts) and project a left or right offset onto valid ground. | After leaving a pool, up to four landings per loaded foot at 100%, 65%, 35%, 15% coverage. No prints in midair or when stationary. |
| Tire | Sample each grounded wheel's swept path against the pool footprint, including fast crossings. Use the actual track width and direction, split at surface changes. | Fade linearly over 6 m of supported rolling travel per loaded wheel. No tracks from airborne wheels or boats. |
| Dragging body | A wet wound, bleeding stump or loaded contact moving along the surface leaves a directional broken smear. Sample at 0.15 m increments. | Break immediately on lost contact. After fresh supply ends, fade over 1.5 m of travel. A still body starts no smear. |
| Hand | A hand touching a fresh wound or pool can leave one oriented partial print on a supported wall or door on the next real contact. | Clear after printing or after 8 s. No new hand-placement animation required. |
| Nearby clothing, face, vehicle or furniture | In Extreme, a verified nearby splash landing adds a small non-emitting stain to the receiving surface. | One secondary landing per impact group. No further propagation. |

On Medium and High, wet footprints, tire marks and drag trails start in Full. Handprints and secondary landings start in Extreme. Discard unused carrier loads after 8 s without contact with a source, on immersion or on identity change. Recover neither elapsed samples nor missing travel after a teleport, stream gap or frame stall above 0.25 s. Reuse available surface contacts. Under load skip new marks if the support query budget runs out.

## 7. Performance and assets

Keep [PLAN budgets](PLAN.md#budgets) and existing test limits. In particular Low targets 33 ms, fewer than 300 draws and 800k triangles, with fewer than 270 draws at the perf spawn. Medium targets 16.7 ms, p95 under 20 ms, fewer than 800 draws and 3M triangles. Maintain the 30-minute memory test within 5% of the five-minute sample. High must pass the relative regression check below. All limits apply to the complete scene.

| Limit per client | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Existing wound slots / pool slots | 24 / 4 | 64 / 16 | 128 / 40 |
| Existing splat layer cap | 24 | 96 | 256 |
| Detailed bodies / detailed patches total | 0 / 0 | 3 / 6 | 6 / 12 |
| Active organ assemblies / loose organ pieces (Extreme only for loose pieces) | 0 / 0 | 2 / 1 | 4 / 3 |
| Close range, enter / leave | Disabled | 7 / 9 m | 10 / 13 m |
| Active transfer marks, within decal cap | 0 | 32 | 80 |
| Extra support queries per frame | 0 | 12 | 24 |
| Additional simultaneous sound voices within current mixer cap | 1 | 3 | 5 |
| Pool lifetime, Full / Extreme | 20 / 20 s | 60 / 180 s | 120 / 420 s |
| Maximum extra draw calls in action versus baseline | 0 | 8 | 16 |
| Added resident texture memory | 0 | 8 MiB | 16 MiB |

- Low reuses existing mark geometry, simpler shading, torso reactions and palettes. Low omits close pieces, transfer queries and new resident texture sets. Extreme degrades to the supported Full presentation on Low. Reduced and Off impose stricter limits as defined in §3.
- Prefer visible nearby bodies, then recent injuries, then stable IDs. Limit to two detailed patches per selected body. Render other retained wounds as basic marks. Leaving range releases detail and keeps the wound record. Expire invalid records first, then evict oldest distant marks before visible nearby marks. New tracks share the splat layer's capacity. Never evict non-blood effects to admit a mark.
- An organ assembly consumes one of the detailed patches, replacing its ordinary wound geometry. Loose pieces count against both the organ limit and the existing dismemberment chunk cap. Every tier retains existing independent drop and wall-run limits. Reuse existing dismemberment and spray capacity. Pool transient geometry. Batch surface marks, exclude them from shadow casting, and avoid a material clone per hit. Lazy-load new detail after world entry. Never wait for it to start a match. Use the fallback while loading or if loading fails. Keep the Miami entry chunk and first download inside existing limits. Count every extra surface query, including swept wheel tests and support checks for handprints, against one shared allowance. Prioritize fresh contacts over secondary splash and growth samples.
- If added frame cost exceeds the target, remove secondary landings, loose pieces, extra strands, moving fragments, distant transfers and finally close geometry in that order. Keep reactions, wound location, role cues and ordinary gameplay intact. Fix regressions before release. Do not raise budgets.
- **Asset deliverables.** Provide a reusable wound atlas with coverage, depth/normal, roughness and fabric masks, compatible region masks for the representative rigs, skinned rim and infected part variants, closed chest and abdominal interiors with sockets and compact spill poses for both actor classes, distinct shoe, tread and hand patterns, and short randomized audio layers. Include at least three variants for repeatable impact accents and major wound shapes. Reuse the project’s assets. For missing assets follow [repository rules](../CLAUDE.md#rules), record source and license in [CREDITS.md](../CREDITS.md), run `pnpm assets:credits`, build via `pnpm assets` and resolve by manifest ID. A rig without validated anchors uses the basic mark. A missing sound contributes silence.

## 8. Build order and acceptance

Each row is a separately reviewable change. A phase can be split into smaller PRs with the same exit criteria. For development builds only, add `?damagePreview=1` to enable completed phases until the replacement passes its tests. Keep the content policy active on both paths and never let the preview elevate a content choice. Remove the flag at release.

| Phase | Scope | Required exit |
| --- | --- | --- |
| 0. Baseline and settings | Capture current scenes, counters and timing. Add policy, selection, event grouping, life cleanup and receiver interfaces. | Test all 12 setting/tier pairs, saved and URL choices, blocked storage, duplicate events, mixed hit groups, cabin glass and reuse. Off shows zero graphic effects. |
| 1. Wounds | Start with a clothed human and a matching infected, then inventory compatible rigs. Add stain progression, wetness composition and fallback. | Orbit near each surface. Three eligible hits at one site reach stage 3 on one wound. No mirroring on another avatar or floating planes on the supported pair. Swim, dry and re-enter detail range without restored stains. |
| 2. Motion | Add local reactions and transition into existing ragdolls. | Pass the muted paired review through the fall using the base infected appearance. Once the pair passes, expand validated masks to player, pedestrian, converted and specialist rigs, recording fallback models. Compare movement and controls with effects Off. Verify a seated pose, a running fall and each support in §5B. |
| 3a. Infected | Add decay, progressive damage, specialist exceptions and loose pieces. | Ordinary, converted, Mire and Brute cases pass. Test delayed roles, already-crawling joiners, crawl then death, cut while a loose piece is active and model reuse. No duplicate limbs or obscured role cues. |
| 3b. Organ spillage | Build §5E against the representative pair. Use existing fixed-world support first and integrate additional receivers in phase 4. Once the pair passes, include all validated humanoid rigs from phase 2. | Show exposure, an attached spill, an infected crawl with ground contact, a roll, one Extreme release and sleep. Verify no second release after a camera round trip. Test a missing mask, a seated pose, water, corpse reuse and all caps. |
| 4. Contact | Add receiver lookup, organ contact smears and transfer using existing grounded pools. Use the §6 pickup cutoff from this phase onward. | Verify print count, rolling distance, broken smear, one handprint, moving panel, shattered glass and cleanup. No marks below a bridge or on a floor above the source. |
| 5. Surfaces and aging | Add droplet classes, surface responses, overlap rendering and extended residence. | Advance a controlled clock across every boundary in §6 at each tier. Check merged coverage, dry cutoff, expiry under a still body and correct independent removal. |
| 6. Sound and release | Add spatial layers, asset fallbacks, final quality tuning and parity tests. | Pass sound limits, the two-client check, stress runs and the visual review below. Remove temporary switches after acceptance. |

### Evidence for implementation PRs

- **Automated.** Put pure policy, grouping, stage, lifetime, support and cap tests beside their modules. Extend existing wound, gore, ragdoll severing, wetness and vehicle tests. Include deterministic fake clocks and a render-independent transfer test. Add a Playwright scenario in `e2e/gore.spec.ts` using real clients and the existing `__game` diagnostics. Add development counters for active wounds by life, detail count, spill state, simulated points, releases per life, marks, drops skipped by cap, pending loads and voice count. A disconnected or reused body must retain zero body-owned records.
- **Two clients.** Start Full and Off in the same room. Observe the same recorded sequence, including a seated hit, ordinary infection, a fall, an injured crawler, an untouched Mire and a respawn. Compare authoritative state at equal snapshot ticks, HUD feedback and movement. Only the Full client in this pair presents graphic effects. Repeat with Full and Extreme. Compare confirmed target, event grouping and reported region. Compare local patch placement only for matched rig and pose fixtures. Local particle positions, interpolated poses and retained marks may differ. In a matched severe injury, check that both Full and Extreme show the attached spill on supported nearby rigs, only Extreme permits partial release, and Off and Reduced allocate no organ assemblies. Rejoin without replaying past impacts.
- **Visual review.** Submit matched before/after clips from normal play and 2 m, daylight and night, plus stills at impact, 0.3 s, 2 s and 8 s. Include a light shirt, dark clothing, bare skin, moving car, sand, glass, shallow water, an elevated surface and two overlapping pools. Show the same rig twice to catch shared materials. For §5E capture a side and overhead view at 30 and 60 fps. Reject visible stretching, gaps at the root, floor penetration, persistent jitter or a detached piece reappearing after cleanup. Repeat near-to-far and back on WebGPU and WebGL2. Reject obvious hovering, depth flicker, visible through-body holes, duplicated cuts, detached stains or a pose snapping upright during a fall.
- **Measured performance.** On identical hardware, backend, resolution, camera path and actor sequence, collect three 60 s runs after warmup with the baseline and candidate. Include idle, the paired scene, and [32 active infected including conversions](ZOMBIE-WAVES.md) plus moving traffic, persistent marks and enough simultaneous spill-eligible bodies to exceed the assembly cap. Record median and p95 frame time, draw calls, triangles, texture memory, all cap peaks and first-use hitches. Compare median run p95 with baseline. Allow at most +0.5 ms Low, +1.0 ms Medium and +1.5 ms High while respecting whole-scene budgets. Run a 30-minute churn test including deaths, respawns, cell unloads and room switches. If the baseline already misses a target, report the baseline separately and require no further regression on that metric.
- **Commands and gates.** Run focused `pnpm test -- <file>`, then `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm assets`, `pnpm e2e --trace off` and `pnpm perf:client` as applicable to the implementation. Record hardware and exceptions alongside results. Wait for required CI. Follow repository full-CI rules for test infrastructure, performance budget, prediction, netcode or server tick changes.

## 9. Open threads and accepted risks

| Item | Owner and trigger | Consequence and resolution |
| --- | --- | --- |
| **Close geometry feasibility** | Character rendering owner in phase 1, before mass-producing assets | Test actual skinning, clipping, mirrored UVs and moving joints on two representative bodies. Retain basic marks on unsupported models. If neither passes, block the close-geometry milestone and revise the mask approach before expanding coverage. |
| **Organ motion and clothing fit** | Character physics and art owners during phase 3b | Verify that cloth, recess and spill stay aligned through a fall and crawl. Use the compact pose on failed contact. Require a convincing connected spill for each representative actor on Medium and High before expanding to other outfits. |
| **Material and receiver coverage** | World rendering owner in phase 4 | Map stable tags for pavement, beach, glass, interiors and vehicles. Unknown stable surfaces look like concrete. Missing dynamic support loses a mark. Require demonstrated panel and door support before claiming secondary transfer. |
| Rain wash and runoff | World rendering owner when authoritative rain intensity and exposure exist | Reserve an optional wet-surface input now. Dry weather is the fallback. Until then, rain-driven washing is deferred. Validate with a synthetic wet receiver, then add exposed versus sheltered scenes at integration. No historical backfill. |
| Local divergence and eviction | Client effects owner during phase 6 multiplayer and horde tests | Accept differences in droplets and early mark recycling. Reject mismatched game state or injuries migrating between actors. Revisit networking only if persistent shared evidence becomes a separate product requirement. |
| Art and audio tuning | Art and audio owners after the paired review and final stress run | Timings, palette and intensity can change within caps. Preserve the difference between humans and infected and document the chosen values with the review captures. |

Review the representative pair twice. Phase 2 establishes the wound and motion baseline. Phase 3b verifies organ movement and contact before that artwork expands across the cast.
