# Browser Store Listing

Use this copy for both Firefox Add-ons and the Chrome Web Store so the public listing stays aligned with the shipped extension.

## Name

DTU After Dark

## Short description

Dark mode and practical student tools for DTU Learn, CampusNet, Study Planner, and related DTU services.

## Summary (Firefox Add-ons, 250 characters at most)

Dark mode and student tools for DTU Learn, CampusNet, Study Planner and kurser.dtu.dk: deadlines, bus times, library occupancy, exam schedule, grade statistics, course evaluations, a course map and GPA tools.

## Full description

DTU After Dark is an unofficial browser extension that gives DTU's student sites one consistent dark theme and adds tools students use every week.

What it adds:

- Dark mode on DTU Learn, CampusNet, Study Planner, kurser.dtu.dk, grades and course evaluations. Choose Light, Dark or Auto (follows your device), with DTU colour accents or your own colour.
- DTU Learn homepage: a deadlines timeline for course and exam registration and withdrawal (add them to your calendar), live bus and Letbane departures from Rejseplanen, and a Library panel with live occupancy, today's visitors against a usual day, events and news.
- Study Planner: an exam schedule for each exam period from DTU's exam table, with the student workload rating of each course and "Add to calendar".
- kurser.dtu.dk course pages: grade statistics for the last four exams, the latest course evaluation, the exam date, a map of the courses before and after a course, and textbook links to DTU FindIt.
- CampusNet: weighted GPA with planned grades, and course composition and Retention on participant lists.
- DTU Learn Lessons: download a course as a ZIP: its content and videos, and if you choose, announcements, assignments with feedback, quizzes and discussions.
- Room links: room names on DTU pages open the room in MazeMap.
- Every feature can be switched off in Settings, and any page can be paused.

Privacy:

- Preferences, caches, and feature state are stored locally in the browser.
- Course composition and Retention are on in a new install; they store no names, only each course's participant count. Shared course history, which stores participant names locally, is off until you turn it on.
- DTU After Dark does not include advertising, analytics, heartbeat telemetry, or remote code.
- Live features contact the DTU and third-party services documented in the public privacy policy.
- "Send feedback or bug report" opens a draft in your own mail program with technical details (browser, setup, recent extension errors, the page address with course numbers removed). Nothing is sent until you send it, and you can delete any line.

Write to daniel-yttesen@hotmail.com with bugs, ideas or questions.

DTU After Dark is unofficial and is not affiliated with or endorsed by DTU or any service provider. Information shown by the extension may be delayed, incomplete, or inaccurate; always verify critical information through official DTU channels.

## Screenshots

1280x800, dark mode, taken with `.dtu-dev/shot-store.mjs` (local-only; it hides the signed-in name). Chrome takes the first five.

1. Deadlines timeline and live bus departures on the DTU Learn homepage.
2. Exam schedule in the Study Planner, with workload ratings from course evaluations.
3. Grade statistics and the latest course evaluation on a kurser.dtu.dk course page.
4. Course map: the courses that lead to a course and the courses it leads to.
5. Library panel: live occupancy, today against a usual day, and events.
6. Settings: Light, Dark or Auto, accent colours, and one switch per feature.

## Version 9.3.8 release notes

- Course numbers that start with letters (KU002, MA100, LY300) are links to their course page, like other course numbers.
- Course pages: no book bar for things the library does not have, such as a course's own lab manual, a set of notes or a compendium.
- Grades on course pages: the grade distributions of past exams now ship with the extension (DTU's public grade statistics, saved 17 December 2026), so a course page asks karakterer.dtu.dk only for exams held after that, at most once a day.
- Student evaluation on course pages reads the course's Information tab at most once a day.
- When karakterer.dtu.dk or kurser.dtu.dk shows its "Verify you are human" check, the Grades and Student evaluation boxes say so and link to DTU's page, instead of saying there is no data.
- No new permissions.

## Version 9.3.7 release notes

- GPA tools: in a planned grade, type the start of a course number or words from its name and pick the course from a list (arrow keys and Enter, or the mouse). The number, name and ECTS fill in from the course catalogue the extension already includes. Course numbers that start with letters (KU, MA, LY) are included.
- Settings shows the version beside the name. Hover or press it to see what is new in that version.
- No new permissions.

## Version 9.3.6 release notes

- GPA tools: pressing Enter in one of our fields no longer submits the page (it could publish your grades). The grade picker shows the letters, 12 (A) to -3 (F), and a new planned grade goes on top. Our rows line up with DTU's grade table.
- Links keep DTU's own colours instead of the accent colour. Course numbers on the DTU Learn homepage are links in light mode too, and links stay readable on coloured headers.
- Light mode: the CampusNet Toolbox menu is readable again. Dark mode: no grey strip under the Learn homepage, announcement titles in plain text.
- Download course: Download new also finds a replaced file that has no date. Five fixes to the ZIP file, and one failing item no longer stops the rest.
- Exam schedule and deadlines: summer course exams read from the course page, stable calendar event IDs, Copenhagen dates.
- No new permissions.

## Version 9.3.5 release notes

- DTU Learn: no more grey blocks on the dark page. Layout boxes on older pages (surveys, quiz results, self assessments and others) now take the colour of what is under them.
- Announcements and other course text that a teacher wrote in black are now readable in dark mode; coloured text keeps its colour, made lighter.
- Room links: "auditorium A081", "room A083" and similar now open MazeMap at the right auditorium, also when no building is written.
- Firefox: no white bar between the parts of a survey page. Quiz results: question frames and the tick for a correct answer are dark.
- No new permissions.

## Version 9.3.4 release notes

- Self assessment pages: the answer you pick is a clean dark row, and the feedback that opens beside it is dark and readable (it was white with light text).
- kurser.dtu.dk: the course map appears right away again without moving the page, and reads the prerequisites once the page has loaded. Book suggestions wait for the whole literature list.
- No new permissions.

## Version 9.3.2 release notes

- kurser.dtu.dk: the course map appears right away again without moving the page, and reads the prerequisites once the page has loaded. Book suggestions wait for the whole literature list.
- No new permissions.

## Version 9.3.1 release notes

- Course map on kurser.dtu.dk: on a slow page load it could say "No prerequisites listed" for a course that lists some. It now reads the page once it has finished loading.
- Saved drafts are restored in a safer way (Chrome; the Firefox version already had this).
- No new permissions.

## Version 9.3.0 release notes

- Quiz pages: an active quiz no longer makes Firefox say the extension is slowing it down. The chosen answer is a dark row you can read, a struck-out answer gets a clear red line, and the question number tiles and the line under the title are on the page colour. A built-in safety stops the extension from restyling a page if it ever starts repainting the same thing over and over.
- Download course: the ZIP keeps the Content folders, and sections work as a tree (ticking a section ticks the ones below it). Under "Also save", discussions, assignments and quizzes inside a section are saved too, and hosted videos and interactive lessons are saved as separate downloads. After a first download the panel remembers what it saved: "New only" saves just what is new or changed, "Everything" saves it all again. Big courses work in Chrome, file names Windows can open are used, and files with unusual names or extensions are no longer lost.
- DTU Learn: unsent discussion replies and assignment comments are saved on your device and come back after a timeout. The Content page remembers which folders were open and where you scrolled. Tab titles start with the course number. Course numbers in Learn and CampusNet text are links to kurser.dtu.dk, and the My Course menu starts with "Course description". Assignment, quiz and content lists show "Due in 2 days" next to bare due dates.
- Deadlines: the exchange application deadline lists every date partner universities give, not only the most common one.
- kurser.dtu.dk and Study Planner: the Exam date row says whether the course fits your saved plan. The Grades widget shows winter results from December.
- Dark mode: Discussions, Atomic Search, group avatars, the Calendar month picker, loading spinners, evaluering.dtu.dk and the eksamensplan.dtu.dk header are dark all through. Printing gives dark text on white paper. It also works beside Dark Reader.
- Menu bar: Bus times, Settings and Library fold into D2L's More menu when the bar is full, also at high zoom. Small "New" labels replace the first-visit popups.
- Settings: a filter box finds a setting by name, and the bug report mail lists your setup and recent problems.
- Library: the dashed "usual" line compares the same kind of day. Pages shift less while they load.
- Accessibility: every dialog keeps Tab inside it, controls have spoken names, and the Deadlines timeline stays readable in Windows high contrast.
- No new permissions.

## Version 9.2.0 release notes

- Download course: the Lessons download now saves a whole course. Under the content sections, "Also save" adds Announcements (with attachments), Assignments (your submissions and the teacher's feedback, including pen marks written into your PDFs and the rubric), finished Quizzes, Discussions (with attached files) and Grades, each as a page that opens without DTU Learn; a short grey line under each option says what it saves. Each section shows its videos and their size, and videos are saved as separate downloads.
- Deadlines: "Add to calendar" downloads the next 12 months of course and exam deadlines as calendar events. An optional Exchange Deadline row (Settings, off by default) shows the exchange application deadline from DTU Beyond Borders, and once it has passed, says when the next one is or that none is listed yet. When a DTU page fails, the widget keeps the last good copy and says how old it is.
- CampusNet Grades: "Grade not on this page yet" lists each planned exam whose grading deadline has passed with no grade showing, and a new grade is marked "New".
- kurser.dtu.dk: the Exam date row shows the date and period, with DTU's grading deadline behind a small info button (and the exam table slot when the page does not already show it). Oral exams, and written exams whose course page says so, note that the exam may run over several days. Courses agreed with the teacher say so. The Grades widget now says how many registered students sat the exam.
- kurser.dtu.dk Course map: the row now shows a small picture of the map itself, with how many courses come before the course and how many build on it; click it to open the full map.
- kurser.dtu.dk Course literature: DTU's own text stays as it is, with the book links added after it, using a shipped list of each course's books for cleaner titles and authors.
- Study Planner: the exam schedule gives each exam DTU's grading deadline. The Register/Withdraw dialog no longer covers the page in grey, and DTU's loading spinner is visible in dark mode.
- Course composition (CampusNet participants): the study line filter reads the participant list page only and never requests CampusNet's participant export, and the page buttons are hidden while a filter shows the whole study line.
- Slow widgets show grey placeholder bars shaped like their content while they load.
- Paused pages: a pause rule saved on one DTU site now works on every DTU site.
- Dark mode reaches DTU Learn components as soon as they appear, without retries; the older DTU Learn tools (Announcements, Classlist, Assignments) get dark dropdowns and tooltips; picture tiles in the navigation bar and classic pages inside Lessons are dark too.
- Dates follow Danish time on every widget, so a computer set to another time zone no longer sees deadlines a day off around midnight.
- A DTU server that does not answer now ends in an error message after 20 seconds (60 for library news and events) instead of loading forever.
- Fixes: the Library panel is fully opaque in Firefox, DTU's evaluation reminder is no longer drawn under the deadlines timeline, course codes with letters count on CampusNet, old cached pages are cleared so storage cannot fill up, a red DTU header can no longer freeze the tab, clicking a study line in Course composition shows every student in it, and the menu arrow next to a DTU Learn homepage widget title no longer shows dark corners.

## Version 9.1.0 release notes

- New exam schedule in the Study Planner: an "Exam schedule" tab shows one exam period at a time with a day strip and one line per course: date, format and the workload rating from the course's latest evaluation. Dates come from DTU's published exam table; you can change a date or format, and courses in your basket show under the period they fit. "Add to calendar" downloads the exams as calendar events.
- Course pages on kurser.dtu.dk get an "Exam date" row with the exam day from DTU's exam table for each period the course runs in.
- New Course map on kurser.dtu.dk: a "Show map" button under Academic prerequisites opens a map of the courses that lead to a course and the courses it leads to, including older courses no longer in the catalogue.
- Redesigned Deadlines widget: each period's dates are printed on its marks, the next step sits under the period name, and only periods with a deadline in the next 60 days show.
- Dark Mode is one choice in Settings: Light, Dark or Auto. Auto follows your device's light or dark setting on every DTU site.
- The Library panel's visitor chart shows today as a filled line against a usual day, with the live count marked "now" and DTU Library events labelled above the hours they run. A reading older than two hours shows as unavailable instead of as the current count.
- On CampusNet participant lists, hover a study line in Course composition to see who it counts, and click it to show only those students. Course composition and Retention are on in a new install; Shared course history stays off until you turn it on.
- The Bus widget includes the Letbane (line L), no longer lists the discontinued 300S, and shows Copenhagen times across the clock change.
- Accent colours repaint the Study Planner, CampusNet and kurser.dtu.dk at once.
- Settings switches have names for screen readers, the bus setup is a proper dialog, and the device's reduce-motion setting stops the extension's animations.
- Safer links: deadline, library feed and Content shortcut links only open the DTU or https addresses they should.
- Course content download never saves a sign-in page as a file and names files that failed.
- When saved settings or a DTU page cannot be read (GPA, planned grades, bus settings, grade statistics), the widget says so instead of showing a wrong result.
- Search Courses on the DTU Learn homepage is off until you turn it on in Settings.

## Version 9.0.0 release notes

- Redesigned the Deadlines widget on the DTU Learn homepage. It now shows one row per semester and exam period, with registration and withdrawal dates labelled on the chart, drawn in your accent colour, and "Closes tomorrow" or "Opens in 15 days" beside each row. DTU's deadline pages are checked once a day, so the refresh button is gone.
- Redesigned the Bus Departures widget: one row per line with its next bus, minutes that count down, "delayed 3 min" for late buses, and a layout that fits narrow windows. Reaching Rejseplanen's monthly limit no longer switches the widget off, and a slow connection no longer makes it flip between "Loading" and "No upcoming buses". Line badges now use Movia's own colours: blue for S-buses and green for E-buses.
- Room links now work in DTU Learn announcements and open the exact auditorium in MazeMap.
- Closing the Library panel no longer leaves the page unable to scroll.
- Fixed a DTU site occasionally staying light while Dark Mode was on.
- Textbook links now also appear on Danish course pages.
- Accent colours stay readable on every preset, including light ones like DTU Yellow and DTU Grey. The custom colour picker previews live and saves once.
- On CampusNet participant lists, students with both a bachelor and a master count under the master, groups inside a course keep their own Retention Radar count, and the full list loads in Firefox.
- Every setting was audited: switching a feature off now takes effect cleanly even while it is loading, and many features stopped rewriting the page while idle, so keyboard focus stays put. Textbook links show one set of links per book, and Course Evaluation and Grade Statistics retry after a failed load instead of reporting no data.
- The CampusNet "My courses and groups" menu matches Toolbox in dark mode.
- On CampusNet Grades in dark mode, the table sits on the page background instead of a grey block, and course numbers are shown as links to their grade distribution again.
- The grade table's columns stay put when you hide a grade or add a planned one, and "Add planned grade" is now a small button beside "Only show passed courses".

## Version 8.1.0 release notes

- Redesigned the grade and evaluation widgets on kurser.dtu.dk. Grade statistics now default to the main exam instead of a small re-exam sitting, pass/fail courses are read correctly, and you can switch between the last four exams.
- Course content downloads handle large courses: scanning takes seconds instead of minutes, downloads always produce a ZIP, and courses over 2 GB are split into parts.
- Darkened the Lessons table of contents, the public course evaluation results on evaluering.dtu.dk, and made links in course text visible again.
- Room links now recognise codes like "R0.15.A" and show in the link colour.
- Settings and the Library panel work fully by keyboard, with visible focus and better contrast in both modes.
- Redesigned Retention Radar and Course Composition on CampusNet participant lists. The extension no longer changes the participant page size, so big courses load faster and do not wait on hundreds of profile pictures.

## Version 8.0.3 release notes

- Made lesson bulk downloads much faster to start. The scan no longer downloads every file once just to look inside it, and it checks several pages at a time.
- Added a Cancel button while a bulk download runs. Cancelling, or leaving the lessons view, stops the run, discards what it had collected, and starts no download afterwards.

## Version 8.0.2 release notes

- Made DTU Learn noticeably faster. Repeated searches of the page structure are now cached and shared between features, so course, lessons, and homepage views spend far less time waiting on the extension.
- Stopped the lesson download control from scanning pages that can never use it.
- Fixed the Library and Settings menu entries swapping places while a course or lessons page loaded; they now appear once and stay put.
- Darkened the "Are You Still There?" session-expiry message so an idle page no longer flashes a white box.

## Version 8.0.1 release notes

- Prevented Library occupancy refreshes from exhausting the shared service's daily database allowance, without changing the current count, daily graph, historical comparison, or manual refresh controls.

## Version 8.0.0 release notes

- Redesigned the DTU Learn Deadlines widget as a compact academic roadmap with clearer periods, deadline states, accessible details, and informative hover/focus explanations.
- Made the folded Deadlines header shorter and stable so its title and chevron stay aligned without jumping or clipping.
- Fixed bus-line settings so removing every saved route keeps the list empty, and unified the modal's structural backgrounds.
- Matched the Library modal backdrop to Settings with a transparent page blur instead of an extra dark wash.
- Reduced unnecessary deadline network requests while preserving manual refreshes, partial-cache recovery, and clear stale-data notices.
- Expanded and refined dark-mode coverage across DTU Learn, CampusNet, Study Planner, course pages, and evaluation pages.
- Hardened the public source and release boundary to exclude credentials, private data, development tooling, logs, and build artifacts.
