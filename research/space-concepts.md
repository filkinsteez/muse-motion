# Shared Space concepts: design + motion spec

**For:** Eric Filkins · **Written:** Saturday 2026-12-05 · **Status:** Concept — for approval (not shipped UI)
**Figma:** [Muse Network Launch → "Spaces — concepts"](https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Muse-Network-Launch?node-id=20-323) (page `20:323`)

## 1. Summary

Three Shared Space concepts, each drawn as **Before → three payoff keyframes → After** at 393×852. Payoffs are timed at **24 fps for 3.5 s (84 frames)**. Each story follows the video structure: a phone request, then the two Muses agreeing, then a cut back to the Space.

| Space | Video | Story | Payoff (first ~1 s) | User touch |
|---|---|---|---|---|
| Family hub | ~60 s hero (parents) | Maya and Dan co-parent. Thursday's 1:30 early-release pickup goes to Dan. | The empty "Unassigned" slot fills with Dan's avatar and "Dan's picking up", then shows "Confirmed". | Heart on Dan's pickup |
| Ski weekend | ~15 s close friends + hero | Maya and Priya. The Muses find Jan 22–24, 2027 and book a cabin in Truckee. | Three saved places become one "Booked" card ("Jan 22–24"), and the itinerary staggers in. | "I'm in" on the 2-day lift ticket |
| Invoice board | ~15 s work partners (SMB) | Rosa (studio owner) and Marcus (finance partner). The Muses match deposits and remind overdue clients. | Four red "Overdue" chips flip to "Paid · skipped" or "Reminder sent", and "Collected" counts up from $8,820 to $14,300. | Thumbs-up on the Muses' update |
| Parents vignette | ~15 s, Network only | No Space. A payoff idea only (section 8). | — | — |

Every frame carries a "Concept — for approval" pill in a layer named **"Concept label — hide for render"**. It sits under the device's Dynamic Island zone (126×37 pt, 11 pt from the top, per `src/compositions/device/geometry.ts`), so hide it for final renders. All copy is live text, with no screenshots.

## 2. What's on the page

Layout runs top to bottom. The page header is `32:2316`, with the concept kit (`22:355`) to its left. Then come Family hub (section `25:294`), Ski weekend (section `28:1353`), and Invoice board (section `30:1860`). The parents-vignette note (`32:2324`) is last. Each section has a story line plus a caption above each frame giving its frame number, time, and what's happening.

### Reused from the Muse design system (nothing was redrawn where a DS asset existed)

- **Chrome:** the real Shared Space nav bar from `8:702` (glass menu button, Jollybot avatar, glass "more" button), cloned into the local component `Space Nav Bar` (`22:266`). The frame background is `#F8FAF9`, matching `8:702`, with a 50 pt corner radius like the reference. The repo's device mask uses 55 pt, so the mask takes precedence.
- **Muse DS Primitives:**
  - The `Avatar` set, used for Muse characters: Jollybot (your Muse), Fox (Dan's), Penguin (Priya's), and Robot (Marcus's).
  - Muse Colors: Text & Icons Primary, Secondary, and Tones (Blue, Warn, Success, Destructive); Fills (Primary Elevated, Secondary, Primary Inverted, Tag, Tones Bold/Light); Borders/Divider.
  - Muse Spacing (2–24) and Muse Radius (8–24, 9999).
  - UI Type styles: Body, Subheadline, Footnote, Title 3, Large Title 3.
  - Brand Type/Heading Large 2 (Optimistic Disp 48/56), used only for the big payoff numbers.
- **Muse DS Mobile:** `Checkbox` (to-dos), `Standard Button` ("I'm in"), and `Circle Button` (inside the nav).
- **XMDS | Meta Icons 2.0:** houseUsers2, snowflake, receipt, calendar, clock, check, send, aiStars3, heart, thumbUp, logCabin, bed, ticket, car.
- **Type:** Optimistic AI VF throughout, with Optimistic Disp for the big numbers. A font check returned no offenders.

### Local concept kit (`22:355`), for elements the DS doesn't have

There is one new text style, `Spaces concept/Eyebrow` (13/18 SemiBold, +0.8 px, uppercase, derived from Footnote/Emphasized). The components:

| Component | ID | Notes |
|---|---|---|
| Space Nav Bar | `22:266` | Clone of `8:702` chrome (DS instances inside) |
| Concept Label | `22:357` | Review annotation; literal colors on purpose |
| Person Avatar (5 people × 24/32/40) | `22:360` | Initials only: Maya, Dan, Priya, Rosa, Marcus |
| Muse Pair (Fox/Penguin/Robot × 20/28) | `22:391` | Jollybot + the other person's Muse (DS Avatar instances) |
| Status Chip (5 tones × Subtle/Bold) | `22:422` | 15/20 label (no tiny payoff text). Subtle tint is the tone color at 10–14%, carried as a token-bound "Tint" layer |
| New Badge | `22:463` | Sparkle + "New"/"Updated" (Fills/Tag) |
| Touch Indicator | `22:467` | Motion reference only |
| Section Header | `24:140` | |
| To-do Row (Open/Done) | `24:143` | DS Checkbox + owner avatar swap |
| Space Header (Family/Ski/Invoices) | `24:168` | Eyebrow, title, "Shared with …" avatars, "Muses connected" |
| Day Cell | `25:136` | Week strip with owner dots |
| Pickup Card (Unassigned/Assigning/Assigned/Hearted) | `25:151` | Family hero |
| Agenda Row | `25:268` | |
| Lodging Option Row | `28:1153` | |
| Itinerary Row | `28:1174` | |
| Lift Option Row (Open/Joined) | `28:1181` | |
| Lodging Card (Options/Choosing/Booked) | `28:1209` | Ski hero |
| Collected Card (Before/Counting/Updated/Liked) | `30:1731` | Invoice hero |
| Invoice Row (Overdue/Reminder/Paid) | `30:1815` | |

### Video legibility

The phone in a 1080×1920 cut displays at roughly 1.7–2.3×. Payoff elements are therefore big:
- Key numbers ("1:30 PM", "Jan 22–24", "$14,300") are 48 pt.
- Names and titles are 20 pt.
- Chips are 15 pt semibold.
- Nothing in a payoff is smaller than 13 pt.

Each hero card sits in the upper-middle of the screen, where the eye lands after the cut.

## 3. Motion conventions

- 24 fps; `f00` is the first frame on the phone after the cut from the Muses shot. The payoff runs f00–f84 (3.5 s).
- Frame count = seconds × 24 (6 f = 0.25 s, 8 f = 0.33 s, 12 f = 0.5 s).
- Easing tokens:

| Token | Use | CSS cubic-bezier | After Effects approximation |
|---|---|---|---|
| Standard out | Entrances, fades, small slides | (0.2, 0, 0, 1) | Ease in, incoming influence ~85% |
| In-out | Morphs, chip width and color flips, layout shifts, scroll | (0.65, 0, 0.35, 1) | Easy ease, 60/60 |
| Exit | Fades and scale-outs | (0.4, 0, 1, 1) | Ease out, outgoing influence ~70% |
| Pop | Avatar, chip, badge, and reaction pops (~6% overshoot) | (0.34, 1.56, 0.64, 1) | Keyframes 0.6 → 1.06 → 1.0 |
| Count | Number count-ups and progress fill | (0.16, 1, 0.3, 1) | Expo out; whole dollars, tabular figures |

- Checkmarks and strikethroughs draw as path trims (0→100%) with Standard out. Text swaps go out in 4 f, sliding 6 px up, and come in over 6 f from 8 px below.
- Layout changes (cards growing or shrinking) move everything below in the same frames with the same easing, with no jump cuts.

## 4. Space 1: Family hub (hero, parents)

**Personas:** Maya (you) and Dan, co-parents. Their kids appear only as activities ("Swim lesson", "Early-release pickup"), with no names, schools, or faces. **Muses:** Jollybot (Maya's) and Fox (Dan's), shown as connected.

**Suggested video beats (optional copy):**
1. **Phone (Maya):** "Can Dan take Thursday's 1:30 early pickup? I'm stuck in a client call."
2. **Jollybot:** "Maya's in a client call 1:00–2:30 Thursday. Can Dan do the 1:30 pickup?"
3. **Fox:** "He's free 12 to 3. Done — it's on his calendar."
4. **Jollybot:** "Perfect. Updating the family hub."

**What's shared with whom:**
- The hub is shared by Maya and Dan. Both see the week, owners, activities, to-dos, and reactions.
- Across the Muse connection, only availability is shared: Dan is "Free 12–3 PM". Maya's "client call 1:00–2:30" appears only on her side as "You're in…"; Dan's side would read "Maya's busy 1:00–2:30" (see open questions).
- Dan sees Maya's heart.

### Copy and data on screen

| Area | Content |
|---|---|
| Header | "FAMILY HUB" · "Week of Dec 7" · avatars M + D · "Shared with Dan" · Jollybot + Fox · "Muses connected" |
| Week strip | M 7 (Maya dot) · T 8 · W 9 (Dan dot) · **T 10** (selected; orange "open" dot that turns into Dan's teal dot) · F 11 · S 12 (Maya + Dan dots) · S 13 |
| Pickup card (every state) | "THU, DEC 10" · **"1:30 PM"** (48 pt) · "Early-release pickup" |
| Pickup card, Before | Chip "Needs someone" (warn, clock) · dashed "?" slot · "Unassigned" · "You're in a client call 1:00–2:30" · calendar icon "Added by you · Mon" |
| Pickup card, KF1 | Chip at 35% · Dan "D" avatar scaling in with a blue ring · "Dan" / "Checking Dan's calendar…" at 55% · Muse pair "Your Muses are coordinating…" |
| Pickup card, KF2 onward | "✦ Updated" badge · chip "Confirmed" (success, check) · Dan avatar · **"Dan's picking up"** (20 pt) · "Free 12–3 PM · on his calendar" · heart button · Muse pair "Sorted by both Muses · Just now" |
| To-dos | "To-dos" · "2 open" becomes "1 open". (1) "Find Thursday pickup", "Thu, Dec 10 · 1:30 PM", owner M; it checks off, gets struck through, and its meta becomes "Sorted by Muses · Dan has it". (2) "Sign field-trip form", "Due Wed, Dec 9", owner M |
| Also this week (below the fold) | Mon 7 "Swim lesson" 4:00–4:45 PM (Maya) · Wed 9 "Soccer practice" 5:30–6:30 PM (Dan) · Sat 12 "Soccer game" "9:00 AM · both going" (Maya + Dan) |

Dates check: Dec 7, 2026 is a Monday, and Thursday Dec 10 is launch day.

### Payoff timeline (84 f)

| Frames | Element | Change | Dur | Easing |
|---|---|---|---|---|
| f00–f05 | Screen | Hold Before | 6 f | — |
| f06–f09 | "?" in slot | Scale 1→0.6, fade out | 4 f | Exit |
| f06–f13 | Slot ring | Dashed orange becomes solid blue (gaps close, color crossfades) | 8 f | In-out |
| f06–f11 | "Needs someone" chip | Fades to 35%, gone by f18 | 6 f | Exit |
| f08–f17 | Dan avatar "D" | Scale 0.6→1.06→1.0, fade in | 10 f | Pop |
| f08–f15 | Owner row background | Warm tint becomes neutral gray | 8 f | In-out |
| f10–f17 | Owner name | "Unassigned" becomes "Dan's picking up" | 8 f | Standard out |
| f12–f19 | Owner detail | Passes "Checking Dan's calendar…" on the way to "Free 12–3 PM · on his calendar" | 8 f | Standard out |
| f18–f25 | "Confirmed" chip | Scale 0.85→1, fade in; check trims f20–f27 | 8 f | Pop |
| f20–f25 | Thursday dot | Orange becomes Dan's teal | 6 f | In-out |
| f18–f21 | Footer "Added by you · Mon" | Fade out | 4 f | Exit |
| f22–f29 | Footer Muse pair + text | Slide in 8 px, fade in: "Sorted by both Muses · Just now" | 8 f | Standard out |
| f22–f29 | "Updated" badge | Slide in 6 px, fade in; sparkle twinkle f26–f33 | 8 f | Standard out |
| f26–f33 | Heart button | Scale 0.8→1, fade in (outline) | 8 f | Pop |
| f34–f39 | To-do checkbox | Fills blue (0.85→1) | 6 f | Pop |
| f37–f42 | Checkmark | Path trim | 6 f | Standard out |
| f38–f45 | Strikethrough | Draws left to right; label goes secondary | 8 f | In-out |
| f40–f47 | To-do meta | Becomes "Sorted by Muses · Dan has it" | 8 f | Standard out |
| f42–f47 | Counter | "2 open" rolls to "1 open" | 6 f | In-out |
| f50–f52 | Touch indicator | Appears on heart (0.6→1, fade) | 3 f | Standard out |
| f52–f54 | Heart button | Press, scale 0.92 | 3 f | In-out |
| f55–f62 | Heart | Outline becomes filled red; 0.92→1.18→1.0; pink tint fades in | 8 f | Pop |
| f56–f60 | Touch indicator | Fade out | 5 f | Exit |
| f63–f84 | Screen | Hold After | 22 f | — |

**Interaction:** Maya hearts Dan's pickup (f50–f62). It's a thank-you that Dan sees. The to-do check-off is done by the Muses, not by Maya.

**Optional scroll (about +1 s):** after f63, scroll the content up 220 px over 18 f (In-out) to reveal "Also this week", then hold 6 f. For a tighter 3.5 s cut, use this scroll in place of the to-do beat.

**Frames:**

| Frame | Node | What it shows |
|---|---|---|
| Before (f00) | `25:299` | Unassigned slot |
| KF1 (f12) | `25:487` | Slot fills |
| KF2 (f30) | `25:675` | Confirmed |
| KF3 (f56) | `25:863` | To-do done, heart tap |
| After (f84) | `25:1053` | Update applied |

## 5. Space 2: Ski weekend (close friends vignette + hero)

**Personas:** Maya (you) and Priya, close friends. Maya is the same user as in the family hub, so the hero film follows one person. **Muses:** Jollybot (Maya's) and Penguin (Priya's).

**Suggested video beats:**
1. **Phone (Maya):** "Find a January weekend Priya and I are both free, and book a place near the slopes."
2. **Penguin:** "Priya's free Jan 22–24. She'd love a fireplace."
3. **Jollybot:** "Maya too. Booking the cabin in Truckee — 8 minutes to the lifts."

**What's shared with whom:**
- The hub is shared by Maya and Priya: lodging, split cost, itinerary, lift-ticket opt-ins, and the packing list with owners.
- The booking confirmation goes to both.
- The Muses share only free/busy windows to find the dates.
- Priya sees "You're in" and the "2 of 2 in" count.

### Copy and data on screen

| Area | Content |
|---|---|
| Header | "SKI WEEKEND" · "Tahoe ski weekend" · avatars M + P · "Shared with Priya" · Jollybot + Penguin · "Muses connected" |
| Lodging, Before | "WHERE TO STAY" · chip "3 options" · "Cabin with fireplace", "Truckee · 8 min to lifts", $389/night · "2BR condo", "Tahoe City · 15 min to lifts", $342/night · "Lodge room", "Kings Beach · 20 min to lifts", $289/night · P avatar "Saved by Priya · Tue · dates TBD" |
| Lodging, KF1 | Chip "Dates matched" (info) · cabin row selected (blue ring, light-blue fill) · other rows at 35% · Muse pair "Dates matched · booking the cabin…" |
| Lodging, KF2 onward | Chip "Booked" (success, check) · **"Jan 22–24"** (48 pt) · "Cabin with fireplace" · "$480 each" · "Truckee, CA · 2 nights · $960 total" · Muse pair "Booked by both Muses · confirmation sent to you & Priya" |
| Itinerary | Before and KF1: dashed empty state, "Plan appears once dates are set". KF2 onward: "✦ New" plus three rows: "FRI · 6:30 PM" Check in at the cabin · "SAT · 8:45 AM" Rentals + first chair · "SUN · 11:00 AM" Check out, drive home |
| Lift tickets | "1 of 2 in" becomes "2 of 2 in". "2-day lift ticket", "$318 each · Priya's in", button "I'm in"; after the tap, "$318 each · You & Priya" with chip "You're in". "Saturday only", "$179 each · no one yet", "I'm in" |
| Packing list (below the fold) | "1 of 3 packed": Snow chains (Priya, done) · Groceries for Friday night (You) · Hand warmers (You) |

Data checks:
- Jan 22, 2027 is a Friday.
- The total is 2 nights × $389 = $778, plus a $95 cleaning fee and $87 in taxes and fees, for $960 ($480 each).
- The 2-day ticket works out to $159 a day at advance pricing; Saturday only is $179.
- Real towns only; no resorts or brands are named.

### Payoff timeline (84 f)

| Frames | Element | Change | Dur | Easing |
|---|---|---|---|---|
| f00–f03 | Screen | Hold Before | 4 f | — |
| f04–f09 | Lodging chip | "3 options" becomes "Dates matched" (crossfade + width morph) | 6 f | In-out |
| f04–f10 | Cabin row | Blue ring draws on, light-blue fill | 7 f | Standard out |
| f05–f10 | Condo and lodge rows | Dim to 35% | 6 f | In-out |
| f06–f11 | Footer | Priya avatar becomes the Muse pair; "Dates matched · booking the cabin…" | 6 f | Standard out |
| f14–f21 | Condo and lodge rows | Collapse (height to 0, fade) | 8 f | Exit |
| f15–f26 | Lodging card | Morphs into the booked layout. Cabin text travels to the title. The card goes from 314 to 238 px, and the sections below move up with it | 12 f | In-out |
| f17–f26 | "Jan 22–24" | Rises 12 px, fades in | 10 f | Standard out |
| f20–f27 | "Booked" chip | Pops; check trims f22–f29 | 8 f | Pop |
| f21–f28 | Price and meta | "$480 each", "Truckee, CA · 2 nights · $960 total" fade in | 8 f | Standard out |
| f22–f29 | Footer | "Booked by both Muses · confirmation sent to you & Priya" | 8 f | Standard out |
| f17–f22 | Itinerary empty state | Fade out | 6 f | Exit |
| f21–f28, f25–f32, f29–f36 | Itinerary rows 1–3 | Rise 10 px, fade in (4 f stagger); icon tiles pop 0.8→1 | 8 f each | Standard out |
| f24–f29 | "New" badge | Pops in next to "Itinerary" | 6 f | Pop |
| f54–f56 | Touch indicator | Appears on "I'm in" | 3 f | Standard out |
| f56–f58 | "I'm in" button | Press, scale 0.94 | 3 f | In-out |
| f59–f66 | Button | Morphs into the "You're in" chip (width shrink, blue to green tint); check trims f62–f67 | 8 f | In-out |
| f60–f65 | Meta and counter | "Priya's in" becomes "You & Priya"; "1 of 2 in" rolls to "2 of 2 in" | 6 f | Standard out |
| f60–f64 | Touch indicator | Fade out | 5 f | Exit |
| f67–f84 | Screen | Hold After | 18 f | — |

**Interaction:** Maya taps "I'm in" on the lift ticket Priya already chose. It's a quick human opt-in alongside what the Muses booked.

**Optional scroll (about +1 s):** after f67, scroll up 240 px over 18 f (In-out) to reveal the packing list with owners.

**Frames:**

| Frame | Node | What it shows |
|---|---|---|
| Before (f00) | `28:1358` | Three saved places, no dates |
| KF1 (f10) | `28:1528` | Dates matched |
| KF2 (f30) | `28:1696` | Booked; itinerary rows at 100/60/20% |
| KF3 (f58) | `28:1883` | "I'm in" press |
| After (f84) | `28:2072` | Update applied |

## 6. Space 3: Shared invoice board (work partners, SMB vignette)

**Personas:** Rosa (you), who owns a small design studio, and Marcus, her finance partner. **Muses:** Jollybot (Rosa's) and Robot (Marcus's).

**Suggested video beats:**
1. **Phone (Rosa):** "Can you and Marcus's Muse chase what's overdue? Skip anyone who's already paid."
2. **Robot:** "Two deposits came in — the dental clinic and the florist."
3. **Jollybot:** "Got it. Skipping those, sending reminders to the bakery and the yoga studio."

**What's shared with whom:**
- The board is shared by Rosa and Marcus: invoices, amounts, statuses, follow-up owners, and the collected total.
- Marcus's Muse brings deposit matches from the business bank feed (generic "bank").
- Rosa's Muse brings client updates from email and sends the reminders by email (generic "email"). Reminders go only to the two overdue clients.
- Marcus sees Rosa's thumbs-up.

### Copy and data on screen

| Area | Content |
|---|---|
| Header | "INVOICES" · "December invoices" · avatars R + M · "Shared with Marcus" · Jollybot + Robot · "Muses connected" |
| Collected card, Before | "COLLECTED · DEC" · chip "4 overdue" (danger) · **"$8,820"** · "of $17,900 billed · $9,080 outstanding" · bar 49% · calendar icon "Last checked by Marcus · Wed" |
| Collected card, KF1 | Chip "Matching payments…" (info) · "$11,560" · "of $17,900 billed · $6,340 outstanding" · bar 65% · Muse pair "Both Muses are matching payments…" |
| Collected card, KF2 onward | Chip "2 reminders sent" (info, send) · **"$14,300"** · "of $17,900 billed · $3,600 outstanding" · bar 80% · Muse pair "Matched by both Muses · Just now" · thumbs-up (outline, then filled blue) |
| Follow-ups header | Trailing text: "4 overdue", then "Matching…", then "2 reminded · 2 paid" |

**Invoice rows** (client · amount · due date · follow-up owner; Before status and meta → After status and meta):

| Invoice | Amount | Due | Owner | Before | After |
|---|---|---|---|---|---|
| INV-1041 "Bakery — holiday menu" | $1,250 | Nov 20 | Marcus | Overdue · "INV-1041 · 15 days late" | **Reminder sent** · "Emailed today" |
| INV-1042 "Dental clinic — website" | $4,800 | Nov 30 | Rosa | Overdue · "INV-1042 · 5 days late" | **Paid · skipped** · "Deposit Dec 3" |
| INV-1043 "Yoga studio — brand kit" | $2,350 | Dec 1 | Rosa | Overdue · "INV-1043 · 4 days late" | **Reminder sent** · "Emailed today" |
| INV-1044 "Florist — holiday cards" | $680 | Dec 3 | Marcus | Overdue · "INV-1044 · 2 days late" | **Paid · skipped** · "Deposit Dec 4" |

Math check (as of Dec 5):
- Outstanding before: $1,250 + $4,800 + $2,350 + $680 = $9,080.
- Billed: $8,820 collected + $9,080 outstanding = $17,900.
- Paid now: $4,800 + $680 = $5,480, so collected becomes $14,300 (80%) and outstanding $3,600.
- Clients are generic business types rather than names, to avoid real businesses.

### Payoff timeline (84 f)

| Frames | Element | Change | Dur | Easing |
|---|---|---|---|---|
| f00–f05 | Screen | Hold Before | 6 f | — |
| f06–f11 | Card chip and list trailing | "4 overdue" becomes "Matching payments…" and "Matching…" | 6 f | In-out |
| f06–f30 | Collected number and bar | Counts up $8,820 → $14,300 while the bar fills 49% → 80%. At f12 it reads ≈$11,560 (KF1) | 25 f | Count |
| f08–f13 | Card footer | Muse pair + "Both Muses are matching payments…" | 6 f | Standard out |
| f08–f15 | Dental clinic chip | "Overdue" becomes "Paid · skipped" (red to green, width morph); check trims f12–f17; meta becomes "Deposit Dec 3" (f10–f15) | 8 f | In-out |
| f11–f18 | Florist chip | Same; meta becomes "Deposit Dec 4" | 8 f | In-out |
| f18–f25 | Bakery chip | "Overdue" becomes "Reminder sent" (red to blue); send icon nudges 4 px and back (f22–f27); meta becomes "Emailed today" | 8 f | In-out |
| f21–f28 | Yoga studio chip | Same | 8 f | In-out |
| f24–f29 | Card chip | Becomes "2 reminders sent" | 6 f | In-out |
| f26–f31 | Footer and trailing | "Matched by both Muses · Just now"; "2 reminded · 2 paid" | 6 f | Standard out |
| f28–f33 | Thumbs-up button | Scale 0.8→1, fade in | 6 f | Pop |
| f34–f47 | Screen | Hold so the list can be read | 14 f | — |
| f48–f50 | Touch indicator | Appears on thumbs-up | 3 f | Standard out |
| f50–f52 | Thumbs-up button | Press, scale 0.92 | 3 f | In-out |
| f53–f60 | Thumbs-up | Outline becomes filled blue; 0.92→1.15→1; light-blue background | 8 f | Pop |
| f54–f58 | Touch indicator | Fade out | 5 f | Exit |
| f61–f84 | Screen | Hold After | 24 f | — |

**Interaction:** Rosa thumbs-ups the Muses' update, which acknowledges it to Marcus. **No scroll needed:** everything fits on one screen.

**Frames:**

| Frame | Node | What it shows |
|---|---|---|
| Before (f00) | `30:1865` | Four invoices overdue |
| KF1 (f12) | `30:1991` | Payments matched |
| KF2 (f30) | `30:2117` | Reminders sent |
| KF3 (f54) | `30:2243` | Thumbs-up tap |
| After (f84) | `30:2371` | Update applied |

## 7. One product family

All three Spaces share the same chrome, the same Space Header, the same cards (white, 24 radius, divider stroke, soft shadow), and the same chips and section headers. Each Muse credit sits in the same place, at the bottom of the hero card with the Muse pair. Each has one user touch on the hero card or list (heart, "I'm in", thumbs-up).

Color carries meaning only through semantic chips; the personality comes from content and icons. The "react to what your Muses did" spot is deliberately the same in the family and invoice Spaces, so it reads as one pattern.

## 8. Parents vignette (~15 s, Network only, no Space)

Maya asks her Muse, "Can Dan take them to the dentist Tuesday at 3:45? I have a review." Cut to Jollybot and Fox agreeing that Dan is free after 3. Cut back to Maya's phone: in the Muse chat, Jollybot replies, "Done — Dan's got Tuesday. It's on both your calendars."

The reply carries a compact event chip ("Tue, Dec 15 · 3:45 PM · Dentist · Dan") that flips from **Pending** to **Confirmed** with Dan's initial avatar and both Muse faces (f06–f18). A generic calendar week view then slides up showing the 3:45 block owned by Dan (f24–f42). Maya hearts the reply (f54–f62), and the shot holds to f72 (3 s).

**This needs an approved Muse chat design** (reply bubble plus event attachment card) **and an approved generic, unbranded calendar look.** The note is on the canvas at `32:2324`.

## 9. Verification

- Every one of the 15 frames was screenshotted and reviewed for alignment, spacing, text overflow, and contrast. Fixes made during review:
  - Subtle chip tints had been rendering solid; they're now a token-bound tint layer.
  - Clipped Muse-credit lines now wrap.
  - Invoice rows were tightened so the fourth row clears the bottom edge.
  - Lift-ticket meta was shortened to one line.
  - Card heights now stay steady across states.
- Validation:
  - All 15 frames are 393×852 and carry the concept label.
  - All text is Optimistic AI VF or Optimistic Disp (no offenders).
  - The only image fills are inside DS Muse Avatar instances.
  - 34–55 live text layers per frame.
- Screenshots:
  - Per frame: `/tmp/space-concepts/final/` (e.g. `family-0-before_25-299.png` … `invoice-4-after_30-2371.png`).
  - Whole-page overview: `/tmp/space-concepts/overview-spaces-concepts-page_20-323.png`.
  - Earlier review passes and references: `/tmp/space-concepts/`.
- Existing frames `0:106` and `8:702` were not modified. The nav bar was cloned from `8:702`.

## 10. Open questions for product

**Characters and naming**
1. Which Muse character represents each other person? We used DS Avatar variants: Fox (Dan), Penguin (Priya), Robot (Marcus). The reference conversation uses the "Nomos" cat image for Nicole's Muse. Swapping is one variant change, but it should match the speech-bubble shots.
2. Are other people's Muses named in Shared Spaces ("Dan's Muse" vs. a Muse name)? Is "both Muses" ("Sorted / Booked / Matched by both Muses") approved copy?
3. Is "Muses connected" the shipped wording for a Network connection in a Space header?

**Autonomy and trust**

4. Does a Muse complete a paid booking (the $960 cabin) without a confirm step? Does it email clients without the owner reviewing first? Should Spaces show "Review" or "Undo" affordances?
5. Do Muses write to personal calendars ("on his calendar"), or only to the Space?
6. What can one Muse share with another: free/busy only, or event titles? We show "Free 12–3 PM" to Maya. Maya's "client call" is visible only to her; Dan's side would say "busy". Is that the intended privacy model?
7. Is bank-feed and email matching ("Deposit Dec 3", "Emailed today") in scope at launch? Is "Paid · skipped" the right label?

**Patterns that may not ship**

8. Reactions on Space updates (heart, thumbs-up) and "I'm in" opt-ins: are these real features? Does the other person get notified?
9. Are the "Updated"/"New" badges with the AI sparkle a shipped pattern?
10. Whose Muse sits in the center of the Shared Space nav (we kept Jollybot from `8:702`)? Does the chrome show members or sharing?

**Data, legal, and visuals**

11. Dates assume the Dec 10, 2026 launch: the week of Dec 7–13, the Jan 22–24, 2027 trip, and December invoices. Shift them if the launch moves.
12. Are real towns OK with legal (Truckee, Tahoe City, Kings Beach; no resorts named)? Are generic client labels ("Bakery — holiday menu") preferred to invented business names?
13. Are kid-adjacent activities (swim lesson, soccer, field-trip form, early-release pickup) acceptable with no names, schools, or faces?
14. Big numbers use Brand Type/Heading Large 2 (48 pt) for legibility in video. Shipped Space UI may cap at Large Title 3 (28 pt). Is that acceptable for a concept?
15. Subtle chips are the tone color at 10–14%, because the DS "Light" tones are too faint on white cards. Is that DS-approved? Do generated Spaces get per-Space theming? The reference plant notebook used a serif display font and green.
16. The frames have no iOS status bar (matching `8:702`). The concept label sits where the Dynamic Island will be, so hide it for renders.
