# Idea pool, 2026-12-06

Planning notes. Nothing in this file is built. An agent picking an item up
should check it against the code first and keep the DTU IT rules (local-only
`DTU_IT_RULES.md`) in mind for anything that touches participant data or
adds fetches.

## How these were made

- **Quality-of-life fixes**: two rounds. Round 1 drew from a box of surface,
  friction and fix. Round 2 went deeper: the maintainer's own requests to
  agents in this project's chats (313 messages since 2026-10-30, sorted by a
  judge model), the store reviews (one so far), what similar extensions for
  Canvas and Brightspace ship (BetterCanvas, Desire2Improve, Trojan Space),
  and a walk through a student's semester (pick courses, weekly work, group
  work, exams, grades, registration). Every item was checked against the code
  with searches; the "Evidence" column says what was found. Not scored by a
  model. Items marked **check** need a look in the live site first.
- **New features** (later sections): 82 ideas from forced random combinations
  (trigger, surface, data, a borrowed idea from another field, a twist, a time
  scale). 26 came from Claude, 56 from DeepSeek. Each was scored with three
  yes/no probabilities from a cheap judge model (jev): a student would use it
  weekly, it is surprising, it is coherent and buildable in an extension.
  Score = the product. The scores sort the list; they are not a verdict. Many
  DeepSeek lines are deliberately forced and read as nonsense.

What the maintainer's requests say about taste, so new work fits: no
crowding (put explanations behind a small "i" hover), nothing that jumps or
pops in without a skeleton, exam dates must never be wrong and always carry
"double check" advice, fewer clicks, and never take over DTU's own text
(append to it).

## Quality of life: do these first

Ranked by payoff for effort. Effort: S under an hour, M a few hours.

| # | Fix | Evidence | Effort |
|---|---|---|---|
| 1 | **Tab titles say which course.** Learn tabs read "02451 Content", "02451 Assignment 2" instead of near-identical D2L titles; optionally a small tab icon in the course's colour. | No `document.title` changes in the code. Colour-coded tab icons ship in BetterCanvas. | S |
| 2 | **Course numbers become links.** A five-digit course number in Learn or CampusNet text (announcements, discussions, descriptions) links to its kurser.dtu.dk page, title on hover. | `darkmode.smart-room-linker.js` already does this for rooms; nothing does it for course numbers. | S |
| 3 | **"In 2 days" next to due dates** in assignment, quiz and content lists, not only in the deadline widget. | The formatter exists in `darkmode.deadlines.timeline.js:252`; D2L lists show bare dates. | S |
| 4 | **Print in light.** Printing a darkened page (assignment text, course description) uses DTU's normal light colours. **Check** in Chrome print preview: light text on white paper is the likely result today. | No `@media print` anywhere in the CSS or scripts. Firefox darkens text when printing; Chrome does not. | S |
| 5 | **Learn remembers your place.** Coming back to a course's Content page restores the open folders and the scroll position. | Only the nav opener's state is tracked (`darkmode.learn-nav.js`); nothing per course. | M |
| 6 | **Course download remembers.** It keeps last time's ticks per course and offers "only what is new since my last download". | Only an "opened once" flag is stored (`COURSE_DOWNLOAD_OPENED_KEY` in `darkmode.lessons-bulk.js`). | M |
| 7 | ~~Undo for a cleared plan.~~ Dropped (Daniel, 2026-12-06): the only wipe came from our own click-sweep test tool, a dev-agent error no student hits; the fix was the sweep's UNSAFE list. | - | - |
| 8 | **"Fits your plan?" on kurser.dtu.dk.** Under the schedule and exam date rows: "Same slot as 02451 in your plan" or "Exam 1 day after your 02451 exam". | Asked for on 2026-11-07 ("this would be nice to know early, when picking courses"). The planner basket and exam table are already parsed; `darkmode.kurser-exam-date.js` does not compare with the plan. | M |
| 9 | **Drafts survive a timeout.** Text typed into a discussion reply or an assignment comment is kept on the device until it is posted, and offered back after a sign-out. | No draft code. D2L ends idle sessions (its session warning was themed in 7ad2fdf). | M |
| 10 | **Settings: filter and undo.** A filter box over the 20 toggles, and "Course Download off. Undo" for a few seconds after switching something off. | 20 toggles, no filter, no undo (`darkmode.settings.js`). | S |

## Quality of life: the rest

| # | Fix | Evidence | Effort |
|---|---|---|---|
| 11 | Exam date moved: when DTU moves the exam of a course in your plan, the row says "Moved from 14 Dec" until you have seen it. | The exam schedule flags dates the student saved and DTU changed (`mergeStudentEntries`, status "changed"); a move for a course the student never edited is not flagged. The maintainer saw an exam change form mid-course (2026-11-07). | S |
| 12 | Settings follow you to your other computer (same browser account). | Settings use `storage.local` and page `localStorage`; no `storage.sync`. | M |
| 13 | Bus widget knows your walk: set minutes to each stop once, and departures you can no longer make are dimmed. | No walking time in `darkmode.bus*.js`. | S |
| 14 | Study Planner slot codes (E3A) show weekday and time on hover. **Check** the planner does not already. | `darkmode.studyplanner-shell.js` shows the slot text only. | S |
| 15 | Course nicknames: "ML" instead of "Introduction to Machine Learning and Data Mining" on cards, in the nav and in tab titles (#1). | Nothing in the code. Desire2Improve (Brightspace) ships it. | M |
| 16 | "?" shows the extension's keyboard shortcuts. | Shortcuts exist (Alt+Shift in `darkmode.learn-shell.js`, Ctrl+Shift in `darkmode.content-shortcut.js`) with no way to find them. | S |
| 17 | Left and right arrow keys switch period in the exam schedule dialog. | No arrow-key handling in `darkmode.studyplan-exam-schedule*.js`. | S |
| 18 | Copy buttons: an exam row (code, name, date), the weighted GPA with its ECTS, a course's code and title on kurser. | No clipboard use anywhere. | S |
| 19 | Participant list says when the full list failed, with "Try again". | Failure is tracked (`piFullListDocFailedPath`) but not shown. | S |
| 20 | Bus widget folds lines with no departure in the next hour into "+2 lines quiet". | Stale dimming and empty state exist; quiet lines still take rows. | S |
| 21 | Course download marks sections already saved in an earlier ZIP. | Needs #6's record. | M |
| 22 | Escape closes every extension dialog and puts focus back where it was. | 12 files handle Escape; audit that all dialogs do and restore focus. | M |
| 23 | Library panel opens on the library you looked at last. **Check** there is more than one to choose. | `darkmode.library.js` stores nothing. | S |
| 24 | Deadline widget says "as of 3 Dec" when it shows cached data after a failed refresh. **Check** whether the age is shown. | `fetchedAt` and staleness are tracked in `darkmode.deadlines.js`. | S |
| 25 | Learn Content folds modules where every item is completed. **Check** that D2L's completion marks are in the page. | Nothing reads completion state. | M |

Dropped after the code check: freshness on bus and library (both show it),
"pause on this page" (Paused URLs has it), naming the exam on kurser's grade
panel (it switches between named exams already), keeping the Learn session
alive (automated requests; drafts, #9, solve the real loss instead).

Already wished for and built, so not repeated: course description button in
a course, folder structure in the course download, exam closeness in Study
Planner, real user count for a chosen study line, "New" labels.

## New features: top picks after the code check

1. **What's new since your last visit**: a course's Content page marks files
   added or replaced since you last opened it and dims the rest. The GPA
   page's "New" mark (`darkmode.campusnet-gpa.js`) is the pattern to reuse.
2. **Next-exam badge**: the toolbar icon shows days to the next exam or
   deadline; a click opens the exam schedule. No `setBadgeText` in the code
   yet; the data and the .ics export exist.
3. **Degree forecast**: in Study Planner each planned course shows an expected
   grade range and workload, from your grades in its prerequisites and the
   course's grade history. Grade stats, course map and own grades exist;
   nothing combines them. The biggest build of the three.
4. **Wild card, name flashcards**: when a group or course starts, local
   spaced-repetition cards of your groupmates' names and photos. Participant
   data stays on the device, but participant features are borderline under
   DTU's rules: check G1 and G2 first.

Dropped: sleep-readiness ideas (students have no sleep data in the
extension), GPA leverage (the GPA projection covers it), commute diff (the
extension cannot tell which bus you took).

## New features: the full pool

| Score | Use | Surprise | Coherent | Source | Idea |
|---|---|---|---|---|---|
| 0.34 | 0.76 | 0.54 | 0.83 | main | Commute diff: the bus widget learns which line and time you actually catch each weekday and shows only that, flagging what changed against your usual (delay, new timetable at semester change). |
| 0.31 | 0.53 | 0.75 | 0.79 | DeepSeek | Sleep Debt Time Machine Tab: when a deadline nears, the new tab page projects a sleep readiness score forward and backward through this week so the student sees the cost of carrying the deadline |
| 0.30 | 0.54 | 0.67 | 0.82 | DeepSeek | Exam League Badge Engine: a background sports league table of exam dates keeps the toolbar badge ranked and one click imports the whole fixture list, removing the planner step |
| 0.30 | 0.58 | 0.7 | 0.73 | DeepSeek | Sleep Transit Gate: a background sleep readiness score watches bus and letbane departures and suppresses commute prompts when the student's future self would lose sleep |
| 0.29 | 0.55 | 0.8 | 0.67 | DeepSeek | Departure Card Gate: opening Learn starts a spaced repetition deck on the bus and letbane board, with each card due before a real departure and a future-self note about what the commute will feel like |
| 0.29 | 0.49 | 0.69 | 0.86 | main | Name flashcards: when a new group or course starts, local spaced-repetition cards of your group members' names and photos, so you remember who people are. |
| 0.29 | 0.5 | 0.68 | 0.85 | DeepSeek | Group Contribution League: when a new file appears, the toolbar badge shows a local-only sports league table of group contributions from participants and groups, with an opt-in social view that never leaves the device |
| 0.28 | 0.49 | 0.75 | 0.77 | DeepSeek | Grade League New Tab: when the student idles into a new tab, their own grades form a whole-degree sports league table that disappears after one read |
| 0.28 | 0.52 | 0.78 | 0.68 | DeepSeek | Idle Prep Tray: when the student is idle on the Learn homepage, a cooking mise en place tray appears with the next course files prepped and a time-machine preview from their past self |
| 0.27 | 0.47 | 0.75 | 0.76 | DeepSeek | Prereq Skip Quest: when a course page sits idle, the prerequisite map turns into a quest log that unlocks only the skipped prerequisites the student no longer needs on the path to the degree |
| 0.27 | 0.49 | 0.7 | 0.78 | DeepSeek | Prereq Quest Homepage: when the semester starts, the Learn homepage turns the prerequisite map into a whole-degree quest chain and crosses out prerequisites the student can skip |
| 0.26 | 0.64 | 0.48 | 0.85 | main | Laid-out Learn: Learn opens on the course with the nearest deadline, its content tree already expanded to this week's module. |
| 0.26 | 0.52 | 0.58 | 0.85 | DeepSeek | Deadline Mise en Place Ping: when a deadline nears, one OS notification preps the exact course files and opens the submission page directly, removing the hunt through course content |
| 0.26 | 0.46 | 0.76 | 0.73 | DeepSeek | Evaluation Guild Board: opening a new tab starts a whole-degree quest board where completing course evaluation review steps unlocks guild badges from aggregate grade statistics, and opt-in classmates can join a co-op track without any personal data leaving their devices |
| 0.25 | 0.49 | 0.72 | 0.71 | DeepSeek | Wing Preflight Whisper: a background preflight checklist over evaluations and grade statistics quietly changes what the student is warned about this week, and an opt-in study wing compares only rotating checklist counts read aloud from a local code, so no personal data leaves the device |
| 0.25 | 0.41 | 0.73 | 0.82 | DeepSeek | Evaluation Quest Shelf: opening kurser.dtu.dk turns evaluation statistics into a whole-semester quest shelf where each completed review opens a local badge, with an opt-in guild comparing only badge names |
| 0.24 | 0.48 | 0.71 | 0.7 | DeepSeek | Degree Mise en Place Tray: when the semester starts, the course catalog and Study Planner combine every course file in the degree into one prepped tray that opens the next needed reading directly and removes the step of visiting each course page, while later-semester files stay chopped and hidden |
| 0.23 | 0.45 | 0.73 | 0.71 | DeepSeek | Idle Study Wing Preflight: when the Learn homepage sits idle, a preflight checklist of this week's course files appears with an opt-in wing of classmates; each device ticks only its own rows and shares nothing personal, just a spoken wing code |
| 0.23 | 0.46 | 0.77 | 0.65 | DeepSeek | Prerequisite Weather Insert: when a new grade or file appears, the next downloaded ZIP or ICS carries a weather-style forecast of which later courses the prerequisite map says are now clear, inverted into a skip today list of fulfilled prerequisites and files you can ignore |
| 0.22 | 0.44 | 0.73 | 0.7 | DeepSeek | Prereq Forecast Badge: when a deadline nears, the badge shows a weather forecast for the prerequisite map and inverts it into the prerequisite work that can be skipped to protect the deadline |
| 0.22 | 0.44 | 0.73 | 0.7 | DeepSeek | Sleep Pull Course Page: when the semester starts, each course page shows a sleep readiness score for this week's course files and pulls the lowest-scoring file to the top with a direct open, removing the scan step |
| 0.22 | 0.43 | 0.72 | 0.72 | DeepSeek | Grade Quest Ladder Badge: when exam period starts, the badge turns every grade in every course and year into a quest ladder whose unlocks are whole-degree milestones |
| 0.22 | 0.39 | 0.76 | 0.75 | DeepSeek | Today's Skip League: opening the course catalog or Study Planner builds a sports league table from the student's own grades that ranks today's courses by how safely they can be skipped, using the catalog to show what replaces each one |
| 0.22 | 0.4 | 0.73 | 0.76 | DeepSeek | Exam Fixture Standings: when a deadline nears, the Learn homepage ranks every exam across all courses and years as a sports league table so the student can see which exam week is next |
| 0.22 | 0.4 | 0.66 | 0.84 | DeepSeek | Post-Exam Fixture Badge: right after an exam, the toolbar badge becomes a sports league table of remaining exam dates and deadlines, and one click imports the table into the planner so the student skips opening Study Planner; it settles for ten minutes |
| 0.22 | 0.47 | 0.72 | 0.65 | main | Degree forecast: Study Planner shows a weather-style forecast for each planned course: expected grade range and workload storm weeks, from your prerequisite grades and historical distributions. |
| 0.22 | 0.38 | 0.74 | 0.78 | DeepSeek | Eval Preflight ZIP: when the student looks stuck, a downloaded ZIP packages an aviation-style preflight checklist built from course evaluations and grade statistics for this week's study plan |
| 0.22 | 0.52 | 0.49 | 0.86 | main | Hot files: a course's content list ranks files by how often announcements and assignments reference them. |
| 0.22 | 0.39 | 0.73 | 0.76 | DeepSeek | Prereq Chain Time Machine: when exam period starts, a course page turns the prerequisite map into a time machine that shows which earlier courses the student can skip revisiting and which future courses will need the chain |
| 0.21 | 0.43 | 0.64 | 0.77 | main | Exam quest board: a shareable list of 10-minute review tasks built from the course's content tree; groupmates pick tasks by code, no personal data shared. |
| 0.21 | 0.46 | 0.76 | 0.6 | DeepSeek | Platform Skip Cards: inside the course page at exam period start, the bus board becomes a deck of spaced repetition cards showing what can be skipped this week, scheduled so each card is reviewed just before the next bus or letbane arrives |
| 0.21 | 0.41 | 0.72 | 0.71 | DeepSeek | Grade File Mise en Place: when a new grade or file appears, the course page replays the new item as a mise en place tray with the next three actions already chopped and a direct button for each |
| 0.21 | 0.45 | 0.53 | 0.86 | main | Dead link watch: flags Learn files that 404 before you need them, tells the student to ask the teacher. (background, p 0.06) |
| 0.20 | 0.47 | 0.76 | 0.57 | DeepSeek | Page Open Preamble Diff: opening any course page shows an inline version control diff of course files since the last visit, inverted so unchanged material is marked skip today |
| 0.20 | 0.49 | 0.69 | 0.6 | DeepSeek | Prereq Weather Deck: when a new grade arrives, the new tab page forecasts the prerequisite map forward and deals spaced repetition cards for the courses the forecast says are now reachable |
| 0.20 | 0.37 | 0.76 | 0.72 | DeepSeek | Local Group Deck: when the student looks idle, a downloaded PDF spaced repetition deck for the whole semester is generated with cards assigned to study groups by anonymous local seat numbers, removing the step of building and splitting decks while no participant name leaves the device |
| 0.20 | 0.42 | 0.58 | 0.82 | DeepSeek | Exam Debrief Prep PDF: right after an exam, a downloaded PDF preps a mise en place debrief with the next exam's dates already pulled, removing the step of starting from scratch |
| 0.20 | 0.45 | 0.52 | 0.85 | main | Course retire: after an exam, that course's deadlines, shortcuts and widgets fold away; only a resit date stays, if you failed. |
| 0.20 | 0.54 | 0.5 | 0.73 | main | Crunch spots: in deadline weeks the planner suggests study rooms likely free at your usual times from occupancy history. |
| 0.20 | 0.4 | 0.68 | 0.72 | DeepSeek | Exam Time Machine Badge: when the semester starts, the badge shows a time machine of every exam in the table across the whole semester and inverts it into the exams that can be skipped in planning |
| 0.20 | 0.43 | 0.69 | 0.66 | DeepSeek | Exam Unlock Whisper: when a new grade or file appears, one OS notification unlocks an exam-booking quest from the exam table and dissolves after the next ten minutes |
| 0.20 | 0.43 | 0.77 | 0.59 | DeepSeek | Sleep-Aware Bus ICS: when a new grade or file appears, a downloaded ICS adds this week's bus and letbane options scored by sleep readiness and annotated as a message from the student's future self |
| 0.20 | 0.45 | 0.51 | 0.85 | main | Note to future self: after an exam, a one-line local note shown next time you look at a course that builds on it. (after exam, p 0.05) |
| 0.19 | 0.39 | 0.77 | 0.64 | DeepSeek | Degree Evaluation Menu PDF: when the semester starts, a downloaded PDF turns every course evaluation and grade statistic in the degree into a cooking mise en place menu with the next review already prepped |
| 0.19 | 0.32 | 0.74 | 0.81 | DeepSeek | Eval Preflight Broadcast: when exam period starts, an OS notification runs an aviation-style preflight checklist over course evaluations and grade statistics, with an opt-in wing that compares only checklist totals |
| 0.19 | 0.42 | 0.64 | 0.7 | DeepSeek | Exam Shuttle Sleep Tab: when exam period starts, the new tab page chooses the next bus or letbane that maximizes sleep readiness and removes the step of checking the departure board |
| 0.19 | 0.47 | 0.5 | 0.8 | main | Video chapters: chapter marks on lecture videos at each slide change, so you jump to a topic. (stuck, p 0.08) |
| 0.19 | 0.55 | 0.56 | 0.61 | DeepSeek | Room Diff Hush: a background version control diff of library and room occupancy sends one disappearing OS notification when a quiet room opens in the next ten minutes |
| 0.18 | 0.51 | 0.47 | 0.77 | main | Resume: when you return idle to Learn, it opens straight to the file or video position you left. |
| 0.18 | 0.43 | 0.51 | 0.82 | main | Unlocked: after an exam is passed, the badge shows how many catalogue courses that unlocked for you. |
| 0.18 | 0.42 | 0.49 | 0.87 | main | GPA leverage: in exam period, each course shows how much one grade step moves your weighted GPA, so you see which exam to put effort into and which barely counts. |
| 0.18 | 0.45 | 0.6 | 0.66 | DeepSeek | Occupancy Commit Route: opening a new tab shows a library and room occupancy diff from ten minutes ago and folds the winning room into a one-click route, removing the search step |
| 0.18 | 0.36 | 0.61 | 0.81 | DeepSeek | Eval Quest Whisper: right after an exam, one OS notification offers a local evaluation quest from course evaluations and grade statistics, with an opt-in wing that compares only quest totals this week |
| 0.18 | 0.39 | 0.63 | 0.72 | main | Ink digest: when feedback with pen notes arrives, a short PDF with only the inked pages. (new file, p 0.05) |
| 0.18 | 0.52 | 0.4 | 0.85 | main | What changed since last year: in week 1, kurser and Learn course pages highlight the diff against last year: new teacher, workload rating change, pass rate shift, new literature. |
| 0.17 | 0.37 | 0.6 | 0.78 | main | Slide diff: when a teacher replaces a lecture PDF, show what changed between versions. (new file, p 0.04) |
| 0.17 | 0.48 | 0.73 | 0.49 | DeepSeek | Room Diff Vanisher: when a deadline nears, the Learn homepage diffs library and room occupancy against an hour ago and vanishes once a quiet seat is secured |
| 0.17 | 0.46 | 0.63 | 0.58 | DeepSeek | Prereq Weather Governor: a background weather forecast of the prerequisite map silently reroutes the student away from courses with unmet chains and marks the skipped equivalents |
| 0.17 | 0.33 | 0.66 | 0.76 | main | Office hours route: a teacher's office or room mentioned on a course page becomes a live walking route with the time it takes. (page open, p 0.08) |
| 0.16 | 0.5 | 0.63 | 0.52 | DeepSeek | Semester Transit Weather Tab: when the semester starts, the new tab page forecasts bus and letbane weather for every course day and scales the board to all courses and years |
| 0.16 | 0.35 | 0.55 | 0.84 | main | Old-mates finder: when a group project starts, list people in the course you passed earlier courses with (local only). (semester start, p 0.09) |
| 0.16 | 0.53 | 0.37 | 0.82 | main | Outage mode: when Learn is down, serve the last cached content tree and downloaded files. (background, p 0.07) |
| 0.16 | 0.33 | 0.57 | 0.85 | main | Exam-day preflight: on the new tab page the day before each exam, a checklist: room on MazeMap, the bus to leave by to arrive 30 min early, allowed aids from kurser, student ID. |
| 0.15 | 0.32 | 0.73 | 0.66 | DeepSeek | Group Recall Home Flash: right after an exam, the Learn homepage shows spaced repetition cards for the student's participants and groups, then erases itself so no classmate names remain on screen |
| 0.15 | 0.42 | 0.7 | 0.52 | DeepSeek | Stuck Room Forecast Ping: when the student looks stuck, an OS notification forecasts library and room occupancy for the next ten minutes and offers one-tap booking to remove the search step |
| 0.15 | 0.48 | 0.37 | 0.85 | main | Submission preflight: reads the assignment text (page limit, format, file name rules) and checks the file you are about to upload against it. (deadline nears, p 0.07) |
| 0.15 | 0.39 | 0.58 | 0.66 | main | Don't go there: when the library you usually use is full, a notification names the reading room or library that is empty right now. |
| 0.14 | 0.38 | 0.79 | 0.47 | DeepSeek | Degree Sleep Time Machine: at semester start, each course page shows a sleep readiness score for the whole degree's prerequisite chain, with a slider that walks from the student's past self to a future self and projects where the chain will be tired |
| 0.14 | 0.31 | 0.74 | 0.59 | DeepSeek | Degree Grade League Tap: opening CampusNet turns the toolbar badge into a whole-degree sports league table of every grade across all courses and years, so one tap shows where the student stands |
| 0.13 | 0.36 | 0.68 | 0.53 | DeepSeek | Ten Minute Grade Prep Siren: a background watcher sends one OS notification in a free ten-minute gap when a grade from any course or year matches a missing feedback pattern, listing the smallest mise en place actions to prep |
| 0.13 | 0.38 | 0.79 | 0.43 | DeepSeek | Grade Day Transit Almanac: when a new grade or file appears, the new tab page redraws a whole-semester bus and letbane almanac using every grade-release day for all courses and years, with a weather forecast on each commute option |
| 0.12 | 0.23 | 0.73 | 0.71 | DeepSeek | Post-Exam Grade Weather Badge: right after an exam, the badge shows a weather forecast of the student's own grade history and a future-self estimate of when results will land |
| 0.12 | 0.23 | 0.64 | 0.8 | main | Exam-timed bus: on exam days the bus widget shows departures that get you there by check-in time, not just the next bus. (exam period, p 0.06) |
| 0.12 | 0.34 | 0.44 | 0.78 | DeepSeek | Evaluation Mise en Place ZIP: a background job keeps a downloaded ZIP of mise en place evaluation summaries for every course and year, refreshed when grade statistics move |
| 0.12 | 0.27 | 0.63 | 0.68 | main | Course readiness report: before registration, a PDF scoring how ready you are for each next course from your passed prerequisites and grades in them. |
| 0.11 | 0.27 | 0.59 | 0.71 | main | Grade push: an OS notification the moment a new grade lands (throttled background check), with your place in that exam's grade distribution. No page to open. |
| 0.11 | 0.27 | 0.72 | 0.57 | DeepSeek | Occupancy Version Tab: right after an exam, the new tab page diffs library and room occupancy against every year of exam weeks and hides today's least useful rooms |
| 0.11 | 0.21 | 0.79 | 0.66 | DeepSeek | Vanishing Group Quest Ping: right after an exam, a single OS notification unlocks a 24-hour quest for the local study group that just finished, then the notification and quest chrome erase themselves and leave only device-local completion state |
| 0.10 | 0.27 | 0.74 | 0.5 | DeepSeek | Venue Diff Board: when exam period starts, the Learn homepage shows a version control diff of library and room occupancy around each exam venue for today, then hides after the student picks a waiting spot |
| 0.10 | 0.26 | 0.77 | 0.49 | DeepSeek | Exam Sleep Governor: when the exam period starts, a background routine uses this exam table plus every historical exam across all courses and years to compute a sleep readiness score and silently cancels non-exam UI bursts for the next ten minutes when the score is low |
| 0.08 | 0.3 | 0.81 | 0.34 | DeepSeek | Semester Occupancy Commit Graph: as a deadline nears, the Learn homepage shows a version control diff of library and room occupancy over the whole semester, with a time-machine scrubber back to the student's past self and forward to the week of the deadline |
| 0.07 | 0.31 | 0.8 | 0.27 | DeepSeek | Ghost Study Room Badge: as a deadline nears, the toolbar badge shows a version control diff of nearby library and room occupancy for the next ten minutes, then disappears without a click and silently routes the student to the quietest room |
