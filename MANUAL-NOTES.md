# Notes for the user manual

**Roland, 2 October 2026:** "As you are building, there are things that have
to be in place for the LMS to function correctly, for example file naming
conventions, clearly labelling document content, etc. I want you to record
these so that you can build a comprehensive manual once the LMS is complete."

This is that record. It is added to whenever something is built that depends
on how a provider prepares their material, names their files or sets up the
platform. It is written for a provider, not for a developer: what to do, and
what happens if it is not done. When the LMS is complete, the manual is
written from this.

Each entry says **what is needed**, **why the platform needs it**, and **what
happens without it**. Where a provider can change a rule, it says where.

---

## 1. Loading a qualification from a folder

### 1.1 What the folder should contain

- **Needed:** the qualification's own three documents: the SAQA qualification
  document, the QCTO curriculum document and the assessment specification.
  Then the provider's material: an alignment document naming the study units,
  the alignment matrix, theory guides, workbooks, summative assessments and
  their answer guides, and workplace documents.
- **Why:** the curriculum document is the authority for every module, topic
  and assessment criterion; the qualification document gives the exit level
  outcomes; the assessment specification says how the external assessment
  is run. Everything else is checked against these.
- **Without it:** a folder with no curriculum document cannot build a
  qualification. Missing documents are listed on the qualification page.

### 1.2 A folder that describes itself (optional, fastest)

- **Needed:** a file `_control/blueprint.json` in the folder, as a programme
  development system writes it.
- **Why:** it states the structure exactly, so nothing is worked out from the
  documents.
- **Without it:** the structure is read from the documents. For a folder
  that does not include one, working out the structure needs the person's
  AI extension switched on.

### 1.3 Documents the platform can read

- **Needed:** Word files as `.docx` and Excel files as `.xlsx` (not the older
  `.doc` or `.xls`); PDFs; nothing password-protected.
- **Without it:** the file is stored and can be downloaded, but nothing is
  read from it. An old Word file is reported with how to resave it.
- **Scanned PDFs (D166, 24 December 2026):** a scan holds pictures of words.
  Upload it as any other PDF, with your AI extension switched on: every page is
  transcribed word for word, sideways pages included, and the document is then
  read like any other. This applies to a new programme in the Studio, adding a
  qualification from its documents, a folder upload, a programme document and
  the Regulator documents shelf. Eight pages took about half a minute in
  testing. A long scan carries on after the page answers: the message says how
  many pages are done; upload the document again and it continues from there. A
  page is transcribed once for each provider and kept.
- **With the extension off:** the Studio and "From its documents" stop and say
  to switch it on. Elsewhere the file is stored and the message says the same.
- **Always:** compare a transcribed document's codes, credits and criteria with
  the original. A word that cannot be made out is shown as `[illegible]`.

### 1.3a Whose credits count

Where a curriculum's module credits do not add up, the **qualification
document's** credits are used, module by module (Heidi, 24 December 2026). The
notes name each module changed and the curriculum's figure. A curriculum whose
credits already add up to the qualification's total is left as it is.

### 1.4 The alignment document

- **Needed:** each study unit named with its code (`SU1`, `SU2`), its exit
  level outcome, and the curriculum modules it covers listed by code
  (`KM-01`, `PM-03`, or the curriculum's full identifier).
- **Why:** this is what places each module under its study unit.
- **Uploading it again** is safe: study units are updated, not duplicated,
  and modules already placed are reported as already there.
- **Without module codes:** the study units are created with nothing under
  them, and the platform says the document names no module codes.
- **Workbooks and summatives per study unit (19 November 2026):** a column
  listing each unit's papers, written as `Formative Workbook 1` and
  `Summative Assessment 1`, settles where each paper goes. A paper listed for
  two units is done once, after the later one, and the earlier unit's check
  shows it as done with that unit. Without the column, papers are placed by
  the modules and topics they name.
- **More than one alignment document in a folder:** the one that lists the
  most papers, then the most study units, is used.
- **FISA instruments** are kept with the qualification and are not captured
  into a study unit; the external integrated assessment is the QCTO's.
- **Check the map (24 November 2026):** after a folder is read and before
  anything is built, every file is shown with where it goes and, for each
  workbook and summative, its guide. Three groups: **Needs you** (a question
  each, answered with one click: what a file is, which study unit, which
  guide, which paper), **Worth a glance** (links made by content, or covering
  more than one unit: tick each, or **Tick all**), and **Settled** (folded by
  study unit, each with **Change**). Every answer is saved as it is given.
  The build button stays held back until nothing needs you and everything
  worth a glance is ticked. A paper can be marked "It has no guide" on
  purpose; a file can be left out. A course or learning path has no study
  units, so no file is asked for one. What is confirmed here is what the
  build follows: a paper's guide and the other units a file covers are kept
  with the documents.
- **Folders for study units (24 November 2026):** a file in a folder named
  for a unit ("SU2", "SU 2 Research", "Study Unit 2", "Unit 2", "Part B") is
  filed in that unit. The file's own name still comes first ("... SU3
  WB1.docx" in folder SU2 is SU3), and the programme's own documents
  (curriculum, qualification document, alignment, schedule) are never placed
  in a unit by their folder. Where a folder and the alignment document
  disagree, the folder is kept and the disagreement is shown on the map for
  a glance. Recommended layout: one folder for the programme documents, one
  folder per study unit, one for FISA material.
- **A matrix for another programme** (one whose curriculum codes are not
  this programme's) is asked about on the map: leave it out, or keep it filed.
  A matrix that names the programme itself, by its curriculum code written
  in full or its programme ID (for example "SP-220320"), is taken as this
  programme's, even where its modules carry a parent qualification's code
  (a skills programme's modules usually do). Put the programme's curriculum
  code or ID in the heading of an alignment document.
- **The default matrix, "Programme map.xlsx" (24 November 2026):** optional.
  **Download the map** on "Check the map", or on a qualification's
  **Programme map** page, gives a spreadsheet already filled in: a **Files**
  sheet (File name, What it is, Study unit, Also covers, Its guide, Leave
  out; "What it is" and "Leave out" are drop-down lists), a **Study units**
  sheet, and an **About** sheet whose first cell, "ROFT programme map", is how
  the platform knows the spreadsheet is its own. Saved in the programme's
  folder as Programme map.xlsx, it is read before anything else on the next
  upload: every file it names is placed as it says, and is settled on the map.
  A row naming a file that is not in the folder, a unit the programme lacks,
  or a guide that is not there is reported; files it does not name are
  placed as read, for the map. The matrix itself is read, not filed.
- **Programme map of a built qualification:** in the qualification's menu.
  Change a document's study unit, the other units it covers, what it is, or
  a paper's guide, without removing the qualification. A paper's new guide
  takes effect when you build again, for a draft paper nobody has answered;
  a paper already live or answered stays as it is. A document moved to
  another unit moves to that unit's steps when you build again, placed
  after the steps of its own kind; a paper moves with it while nobody has
  answered it. A step a learner has already opened stays where it is as
  well, and the build lists it for you to check.
- **Corrections remembered:** when you correct what a file is, the platform
  remembers the shape of its name for your organisation ("Model_Answers_
  Part_A" teaches "model answers part x"), and files the next file of that
  shape the same way, saying so. Only what a file is is learned, never
  which unit it belongs to. Another provider's corrections never affect
  yours.
- **PowerPoint decks (23 November 2026):** a .pptx is turned into a PDF in
  the background after it is filed, one deck at a time; learners and staff
  read the PDF in the page reader and the deck stays as the download. A deck
  whose package has the "ns0:" fault some software cannot open is repaired
  in a copy before converting; the original is never changed. The PDF must
  have one page per slide. A deck that cannot be converted stays
  downloadable and is listed on the qualification's check page. Decks filed
  before this existed are converted when the qualification's page is next
  opened. Supplying PDFs as well is still the surest way.
- **Shared between units (23 November 2026):** a document filed in the last
  of several units it covers is also a step in each earlier unit, so learners
  reach it from every unit it covers. A workbook the alignment lists for two
  units is one workbook with one mark: it opens from the start, the earlier
  unit's page tells the learner to start it there, and it is handed in at the
  end of the later unit. Summatives come after the later unit. The
  qualification page notes each shared item under every unit it covers.
- **Several guides in one unit:** a learner's unit page lists every guide,
  slide set and tools document in the unit, and opens the one chosen in the
  page reader.
- **Papers numbered by letter** ("Part A", "Part B") are treated as 1, 2 and
  so on, in file names and in the alignment's material column; a "Formative
  Assessor Guide" is a workbook's guide. Questions written as "Task 1.1
  [IAC0101] [9 Marks]" or "Question 1.1 [2 Marks]", with guides written as
  "Task: Task 1.1 ... (9 Marks)" and "Q1.1: B", are read as they stand.
- **A curriculum that gives two lines one code** has both kept: the second is
  stored as, for example, "PA0204 (2)", and the import names both so the
  numbering slip can be corrected in the document.
- **The alignment matrix** may be a spreadsheet or a Word table; both are read
  (19 November 2026). A matrix that names another programme's curriculum code
  is filed and flagged, and not used.

## 2. Naming files

### 2.1 The naming convention

- **Needed:** every workbook, summative assessment, answer guide and
  workplace document named to one pattern. The default is
  `{provider} {qualification} {studyUnit} {artefact}{number} [{memo}]`, for
  example `CA 121151 SU1 WB1.docx` and its answer guide
  `CA 121151 SU1 WB1 AG.docx`.
- **Artefact codes (default):** `WB` workbook, `SA` summative assessment,
  `WEM` workplace sign-off. **Answer guide marker (default):** `AG`.
- **Where to change it:** Settings, Naming convention. A provider can set its
  own pattern, codes and marker; the settings page shows how a filename would
  be read.
- **Why:** the filename is how the platform knows which study unit a document
  belongs to, what it is, which number it is, and which answer guide goes
  with which paper.
- **Without it:** documents can still be filed by hand, but a paper is not
  paired with its guide and is not captured automatically.
- **Doubled endings:** a file saved as `CA 121151 SU2 WB1.docx.docx` is read
  as `CA 121151 SU2 WB1`. Renaming it is not needed.
- **A capture counts once committed:** a paper captured but not committed is
  still offered for capture, and Build again reads it with its guide.

### 2.2 Versions

- **Needed:** alternative versions of the same paper marked `V1`, `V2` in the
  filename, with each guide carrying the same version:
  `CA 121151 SU5 SA5 V2.docx` with `CA 121151 SU5 SA5 V2 AG.docx`. A guide
  with no version serves every version of that paper.
- **Why:** versions of one summative become papers of one assessment, used in
  turn for re-sits; each must be marked against its own guide.
- **Without it:** a version can be read against another version's guide.

### 2.3 The guide must be the guide

- **Needed:** the paper and its guide not given each other's names, and the
  learner's paper not carrying the memorandum at the end.
- **Without it:** the platform says so when it reads them (a paper that reads
  like a guide, or a learner's copy that contains the answers), and a learner
  given such a file has the answers.

## 3. Labelling the content of workbooks and assessments

These are what let a paper be captured and linked to the curriculum without a
person going through it question by question.

### 3.1 Section headings

- **Needed:** each part of a paper headed on its own line in one of these
  forms: `Activity 1.1: ...`, `SECTION A: ...`, `SECTION 1: ...`,
  `PART A: ...`, `PART A1: ...`.
- **Without it:** no sections are recognised and the paper cannot be
  captured until a person adds them.

### 3.2 Which module or topic a part covers

- **Needed:** the module or topic named in the heading or instruction of each
  part, for example `Activity 2.1: Multiple Choice Questions (KM0103 &
  KM0104)`, `SECTION 1: KNOWLEDGE MODULE 05 (KM-05)`, or
  `Practical Skill: PM0501`.
- **Why:** a criterion code such as `IAC0301` exists in more than one module
  of the same study unit. The heading says which module is meant
  (added 2 October 2026, lib/criterion-resolve.ts).
- **Without it:** where a code could mean more than one criterion, the
  question is linked to none, and the verification checklist says so.

### 3.3 Assessment criterion codes

- **Needed:** each question, or its row in the guide, naming the criteria it
  assesses, written as `IAC` plus the topic number and the criterion's place
  in that topic: `IAC0301` is topic 03, criterion 1. The curriculum's own
  full codes are also understood.
- **Why:** the link from question to criterion is what proves every criterion
  is assessed, what the assessor judges, and what a moderator samples.
- **Without it:** the study unit cannot be published, because criteria show
  as not assessed.

### 3.4 Questions and options

- **Needed:** questions numbered `1.`, `2.` (or `Q1.`), and the options of a
  multiple-choice question lettered with capitals on their own lines: `A. ...`
  or `A) ...` (a tick box in front is fine). True-or-false statements end in
  `[True / False]`.
- **Without it:** a multiple-choice question is read as a written answer,
  with no options for the learner to pick from.

### 3.5 Marks and answers

- **Needed:** marks printed on each question, task or section (for example
  `[5 Marks]`, or "Each question carries 1 mark" in the instruction), and the
  guide giving the correct option for every multiple-choice and true-or-false
  question, in a table of question numbers.
- **Without it:** a paper whose marks do not add up is captured but cannot be
  answered by learners until fixed; a multiple-choice question with no
  correct answer stops that paper being captured automatically, and it waits
  for a person.

### 3.6 Marking guidance in the assessor guide (9 October 2026)

- **Needed:** each written question's or task's guidance in the assessor guide
  under a heading that names it, in the same part as the paper. Any of these
  is read: `Question 3: ...`, `Question 3 (IAC0203): ...`, `Statement 6 [NEW]:
  ...`, `Task 1 Model Answer: ...`, `Q1 Model Answer (...)`,
  `SUB-SECTION A2.1: ...`, or, in a long question's rubric, a row beginning
  `D1: ...` or `A2.1: ...`. The guidance is everything under the heading until
  the next one.
- **Numbered parts:** under a question that has its own heading and marks
  (`Question C1: ... (20 Marks)`), numbered lines (`1. Draft the Job
  Description... (10 Marks)`) are read as parts of that question, not as
  questions of their own.
- **Without it:** a written question with no guidance cannot be answered by
  learners, and holds the qualification back on "Check and make live".
- **After the guide is corrected:** upload it again and press Build on "Check
  and make live"; papers nobody has changed by hand or sat are read again.

## 4. Verifying and making a qualification live

- **What happens:** once a folder is read, the platform builds each study
  unit itself: its course, its captured papers and its steps, in order (theory
  guides; each workbook after the previous is handed in; the summative after
  every workbook is marked; workplace modules throughout). Everything stays
  in draft.
- **What the provider does:** opens the qualification's verification page,
  looks at anything listed to check, presses **I have checked it**, then
  **Make it live** (two steps since 3 December 2026; the guide moves from
  "Checked" to "Made live"). Both are refused while any regulatory check
  fails, and the page says what is missing and links to it. Building the
  qualification again after it was checked asks for the check again.
- **Marks that do not add up** (1 December 2026): on "Check and make live",
  a paper whose section states one total while its questions add up to
  another has **Correct the marks**. Say which is right: the questions (the
  stated total is changed to theirs) or the total (correct the questions'
  marks, shown with their sum). The platform writes the change into the
  document that prints the figures, the paper or its assessor guide, files
  it as the corrected version, reads the paper again, and records who, what
  and why. Your own copy is not changed: download the corrected file to keep
  it. The platform corrects only where it can find the figures without
  doubt: the section's heading by its title, and each question's mark on the
  line that starts with its number; otherwise it says to correct the
  document by hand. Word documents only.
- **A corrected document** (1 December 2026): open the document and select
  **Upload a corrected version**. The new file is filed in its place, in the
  same study unit and as the same kind, whatever it is called; the earlier
  version stays in the record. Then select **Build again**: a workbook or
  assessment nobody has answered is read again from the corrected file,
  keeping its place, and a paper whose assessor guide was corrected is read
  again with the new guide. A paper learners have already answered stays as
  it was, and the build says so. No need to delete and reload the programme.
- **Removing one document from a programme** (25 November 2026): open the
  document from the programme's Documents, or from its finding on "Check and
  make live", and select **Remove from this programme**. Give the reason; it
  is kept in the audit trail. To keep the file, choose a Library category
  under **Keep it in the Library as**: Accreditation for a document kept for
  QCTO auditors, for example. Learners never see a Library document unless
  its category is Learner guides. Refused while the document is a step on a
  learner's path (take the step off first) or a workbook or assessment was
  captured from it. Take the file out of the source folder as well, so it is
  not uploaded again. Only someone who manages programmes may remove.
- **Documents that do not belong in a programme folder:** another
  programme's matrix, and documents kept for accreditation auditors (a
  learning material or resource matrix, for example). The first holds the
  programme back until removed or accepted; the second belongs in the
  Library under Accreditation.
- **Finding your way round a programme** (1 December 2026): every programme
  page has the programme menu at the top and, under it, the next step with
  what it means and its button (the Overview has the whole step map
  instead). Hover over a menu item or a step, or reach it with the keyboard,
  for a line saying where it goes and what happens there. On "Check and make
  live", what holds the programme back is listed first and numbered, each
  with where it is and how to fix it.
- **What holds a programme back, and accepting it** (25 November 2026):
  each finding on "Check and make live" says what is wrong, **Where** it is
  (the file, the study unit or the paper) and **To fix** (what to do). One
  that holds the programme back must be put right, or, where going live with
  it is possible, accepted with **Accept as it is, with a reason**. The
  reason is required, is kept with the programme with the person's name and
  the date under "Accepted as they are", and is recorded in the audit trail;
  it can be withdrawn. A finding closes by itself once its cause is put
  right. What can be accepted: a document for another programme filed with
  this one, and a study unit with no workbooks or assessments. What cannot:
  a unit not yet built, a paper with no marking guidance or no guide, a
  paper waiting in Capture. A study unit whose workbooks and assessments the
  alignment document places with a later unit (begun here, handed in there)
  is not held back for having none of its own (1 December 2026); the page
  says what it is assessed with. Only someone who may make the programme live may
  accept. "The whole programme" lists findings that belong to no one study
  unit, such as another programme's matrix, and files filed for no unit that
  nothing uses.
- **Build again** is on the qualification page, on each study unit's page
  and on the check page. It fills anything missing, and reads afresh any
  paper that is still a draft, has not been worked on by hand, has not been
  sat by anybody, and fails a check or has a question linked to no
  criterion. A paper somebody has sat or edited is never replaced.
  Selecting **Build again** first lists the files the build reads, by study
  unit, with the date each was filed; only the current version of a corrected
  file is listed (2 December 2026). Choose **Build again from these**, or
  **Upload the folder again from my PC** if a file has changed since it was
  filed. The build reads what is filed on the platform, never the copy on
  your PC.
- **Answer guides:** each written question or task should be headed in the
  guide as it is on the paper, `Question 1.3.1: … (10 Marks) [IAC0101]` or
  `Task A: … [IAC0304]`, with its model answer underneath. The model answer
  becomes the assessor's marking guidance and the bracketed codes link the
  question to its criteria. A written question with no model answer cannot
  be opened to learners.
- **Every study unit with knowledge or practical modules needs its papers in
  the folder.** The alignment matrix saying a criterion is assessed is not
  enough on its own: a unit with no workbook or assessment is held back, so
  that nobody can finish it without being assessed. A unit made only of
  workplace modules is signed off at work and needs no papers.

## 4a. What a learner sees, and when (5 October 2026)

- **The study unit page** shows what the unit is about (its exit level
  outcome), what the learner will learn (the topics of its knowledge
  modules) and its modules, all taken from the curriculum the platform
  already holds. Then the theory guide, read in the page and downloadable;
  then the unit's learning material; then its workbooks and assessments.
- **The theory guide** is filed against the study unit with the kind
  "Theory guide". A PDF is shown a page at a time. A Word guide is shown a
  section at a time, split at its own headings, so it needs proper Word
  heading styles (Heading 1 for chapters, Heading 2 and 3 for modules and
  topics). A guide typed in plain bold text has no sections to jump to.
- **Workbook front page:** every workbook must state on its front page the
  study unit it belongs to and the topics it covers (for example "SU1 WB2:
  KM0103 and KM0104"). Heidi, 5 October 2026.
- **Release through the cohort.** On a study unit whose course has
  cohorts, a learner not yet in a cohort sees the introduction and an
  outline only. In a cohort, each item opens on its date in the cohort's
  schedule, or when the facilitator presses **Release now** on the cohort's
  page, and not before. A row left empty in the schedule is not released.
  A course that nobody walks in a cohort is not held back.
- **Two kinds of cohort, two ways of releasing** (Roland, 5 October 2026).
  A cohort works through either one course or study unit, or a **whole
  qualification**: every study unit on one schedule, its members enrolled
  on each study unit that is live and on each one as it is made live. Each
  cohort releases either **on the schedule** (dates, or Release now) or
  **everything open**, for learners who study independently; they still
  take the steps in order (a workbook after the one before is handed in).
- **Learning material** (videos, diagrams, recordings, slides, documents)
  is added under Learning, Learning material, or from the study unit's own
  page. Each item is kept once and can be added to several study units,
  each time "released with" one of that unit's steps, so it reaches a cohort
  together with that step. Video: MP4 or WebM, up to 500 MB. Learners can
  download everything to use without a signal.
- **A learner handbook for the whole programme** (24 November 2026): a
  learner handbook, learning roadmap or induction pack whose file name names
  no study unit is filed for the whole programme. Learners find it at the
  top of their programme page, under "Your learner handbook", and through a
  link on every study unit's page. It opens once the cohort has released
  something of the programme to the learner; until then it is listed with
  "It opens when your cohort starts". To place it in one study unit only,
  put that unit in its file name (for example "SU1") or change its unit on
  the programme map.
- **YouTube videos** (24 November 2026): "Add a YouTube video" on the same
  page takes the video's link, copied from its Share button, and plays it
  on the study unit's page. Nothing is stored on the platform, which saves
  the server's bandwidth for live classes. On YouTube, the video must be
  **Unlisted** with **Allow embedding** ticked (YouTube Studio, the video's
  Details, Show more). A **Private** video does not play, because YouTube
  only shows it to invited, signed-in accounts. An Unlisted video uploaded
  before 2017 may have been made Private by YouTube; upload it again. A
  YouTube video cannot be downloaded for use without a signal. A course
  lesson whose link is a YouTube video plays it in the lesson as well.
- **Criterion coverage is shown, not enforced** for a study unit. A
  workbook's activities may cover criteria as a whole, and the platform
  takes workbooks as they are.

## 4b. Checking what each person sees (5 October 2026)

- **See it as a learner** (on a qualification) shows the learner's own
  pages for every study unit, with everything unlocked and nothing recorded,
  so an administrator can check the guide, the material and the workbooks
  are all in place before going live.
- **See the platform as a person** (on any person's page under People) is
  for the provider's administrator: the whole platform exactly as that
  learner, assessor, facilitator or moderator sees it, with their menu,
  home page, queues and records. A banner says whose view it is. Nothing
  can be changed while viewing; press **Stop viewing** to return. Each use
  is recorded in the audit log. To check a role, choose one person who
  holds it.

## 5. Languages

- English is the platform's main language. The other languages are machine
  translations, offered to help people who find English difficult, and have
  not been checked by a translator. Where the meaning matters, the English is
  what counts. This is said wherever a language is chosen.
- A provider's own names for things (Settings, Terminology) are kept as they
  wrote them in every language.

## 6. Course packages from authoring tools

- **Needed:** a SCORM 1.2 or SCORM 2004 package, exported as a `.zip` with
  `imsmanifest.xml` at its root, from a source the provider trusts (its
  scripts run with the learner's access).
- **Not accepted:** cmi5 packages.
- **Pass mark and completion:** where a SCORM 2004 package sets a pass mark or
  completion threshold in its manifest, the platform decides passed and
  complete from what the package reports.

## 6a. Reading a cohort's roll-out schedule (7 October 2026)

- **Needed:** an Excel sheet with a header row holding **Dates**, and **WB
  Handout** and **WB Submission** columns (other headings are found by
  their words: Lectures, Alignment With Curriculum Modules, WB Feedback,
  Moderation). A row per lecture date.
- **How things are named:** workbooks as `SU1 WB2` in the hand-out and
  submission columns; a study unit's start as `Study Unit 2` in the
  alignment column; a summative as `SU 2 Supervised Summative Assessment`
  in the alignment column, with its sitting written as `SA2 assessment 10
  Feb - 12 Feb` in the moderation column. Times as `09:00 to 15:00`.
- **What happens:** on the cohort's page, Read the roll-out schedule, check
  what was read, then save. Each workbook opens on its hand-out date and is
  due on its submission date; the theory guide and workplace module open on
  the unit's start; the summative opens and is due on its sitting days; a
  second version of a summative (the re-sit) is left to be released by hand.
  Every dated row becomes a class session. Feedback dates are read but not
  yet used.
- **What a schedule lacks is named** (D95, 3 December 2026): before saving,
  the check lists what the sheet does not say (no hand-out dates, no
  submission dates, no summative sittings, no class times). What it does say
  is still used.
- **The programme's template** (D95): tick **Keep this schedule as the
  programme's template** when reading it, and it is kept against the
  programme (the qualification the cohort walks, or its course). Reading
  another schedule for the same programme replaces it.
- **Or upload it on the qualification** (3 December 2026): the qualification's
  **Build** tab has **Roll-out template**. Choose the spreadsheet, **Check the
  spreadsheet** (classes, workbooks and summative sittings read, and what it
  lacks), then **Keep as the template**. Anyone who builds qualifications or
  runs cohorts may. It is the same template a cohort's upload keeps: the
  later one replaces the earlier.
- **Drafting the next cohort from it:** on a later cohort of the same
  programme, **Draft from the template** moves every date by as many days as
  the start dates differ. A date on a public holiday (the provider's holiday
  calendar), or a weekday class landing on a weekend, moves to the next
  working day; no two dates collide. Check what was drafted, then save, as
  with a file. **Needed:** the schedule's first date is the programme's day
  0, so the first class should be the cohort's start.

## 6ai. A learner's calendar (3 December 2026)

- **My calendar** in a learner's menu (D94): every class session of every
  cohort they are on, every workbook and summative due date, and the
  cohort's external assessment (EISA) date, month by month. Walk-in sessions
  are left out. Classes held online have a **Join** link.
- **Print the schedule** prints the roll-out schedule with the learner's name,
  or saves it as a PDF from the print dialogue. What is already held is
  folded beneath.
- **What it depends on:** the cohort's class sessions and calendar, and its
  EISA date on the cohort.

## 6b. Planning a cohort on the platform (7 October 2026)

- **Where:** a cohort's **Calendar** step. The plan shows as a month calendar
  or week by week under each study unit; beside it, what learners see on any
  chosen day.
- **Plan it for me** drafts a plan from the qualification itself. Each study
  unit starts on a lecture day; its theory guide, material and workplace
  module open then; one workbook a week is handed out and handed in the
  week after; the summative is sat the week after the last workbook is in
  and closes two days later; the next study unit starts the week after.
  Lecture days are the cohort's class sessions where it has them,
  otherwise the cohort's start weekday. A re-sit paper is never dated.
  Running it again replaces the dates; anything released by hand stays
  released.
- **What it depends on:** workbooks recognised as `WB1`, `WB2` and so on in
  their titles, so their order is the hand-out order; a second version of a
  summative marked `V2` in its title, so it is treated as the re-sit.
- **Changing one thing:** click any item to change its dates or release it
  now. The change shows in its new week at once. Clearing both dates puts
  it back to waiting for a hand release.
- **The calendar** (D75, 2 December 2026): the cohort's **Calendar** step
  opens on the month the cohort starts. Each day shows its classes, the items
  opening, the items due and the summative sittings and closing days. Select a
  day to see everything on it, and to add to it:
  - **A class:** its kind (lecture, induction, revision, summative, mock
    EISA, workplace induction) and its times. It is a real class session,
    with its register and its notices; the facilitator, delivery and meeting
    link are set on the class itself.
  - **An item of the programme:** choose it, and whether it opens or is due
    (a summative: is sat or closes) on that day. Its other date stays.
  - Selecting a day also shows what learners see on it.
  - **Week by week** shows the same plan as a list under each study unit.

## 6d. How dates are written (8 October 2026)

- **Where:** Settings, Dates. An administrator chooses one style for the
  whole provider: day, month in words, year (8 October 2026, the
  default); day/month/year (08/10/2026); year-month-day (2026-10-08); or
  each person's own computer settings.
- **"Own computer settings"** uses the regional setting each person's
  browser reports, which normally follows their Windows or Mac settings, so
  two people may see the same date written differently.
- **Not affected:** documents whose form a regulator prescribes (the
  Statement of Results, the Statement of Work Experience, the FISA
  agreement, the enrolment form document) and certificates, which are
  written in the holder's language. Messages the platform writes in English
  and translates afterwards use the default style.
- **Times** are always the 24-hour clock, on the provider's own clock
  (Settings, Clock).

## 6e. Typing dates (8 October 2026)

- Every date box takes the date in the provider's order: 28/10/2026,
  28-10-2026, 28 October 2026 or 28 Oct 2026, never year first unless the
  provider's style is year-month-day. The stored form (2026-10-28) is always
  understood. A calendar button beside each box picks a date instead.
- Under "each person's own computer settings", a reader whose computer writes
  dates month first types them month first.

## 6f. Class sessions date the workbooks (8 October 2026)

- Each class session can name its study unit, the workbook handed out and
  the workbook handed in (or, for a summative sitting, the summative sat).
- Saving the session dates those items for the cohort: a workbook handed out
  opens on the session's date, one handed in is due on it, and a summative
  opens on the day it is sat. The planner and the release list show the same
  dates; nothing needs to be dated twice.
- The meeting link is taken as pasted, with or without https://.
- Lectures are numbered in order, and the next number is suggested.

## 6g. The LEISA on the cohort (8 October 2026)

- On the cohort page, for staff who make statutory returns. It lists, per
  learner, what the QCTO's LEISA workbook still lacks, each name linking to
  that learner's enrolment form, and counts the deadline from the induction
  session: 21 working days for a full or part qualification, 5 for a skills
  programme.
- **What it depends on:** the induction scheduled as a class session of the
  kind Induction; each learner's enrolment form completed; the provider's
  accreditation number in Settings, under **Provider details** (with the
  quality assurance partner, ward code and address, which the statutory
  files also print); the qualification's SAQA ID.
- **The learner's enrolment form** (D104, 6 December 2026) opens with every
  answer the platform already holds filled in (name, identity number, date of
  birth, gender, population group, disability, and anything read from the
  LEISA or an earlier form), for the learner to change what has changed. The
  summaries "What is already on record" and "Still to answer" are folded at
  the top. An identity number must be 13 digits. A learner's email address is
  shown but changed only by the provider.
- Drafting there covers every learner not yet notified. The workbook is then
  downloaded, uploaded to the QCTO and recorded as sent on the enrolment
  notification page.
- **Your own target:** Settings, "LEISA target", takes a number of hours after
  the induction (Curiosa use 48). Each cohort's LEISA then shows that date
  above the regulator's limit, in red once it has passed. Left empty, only the
  limit is shown.

## 6h. The cohort file (8 October 2026)

- **Where:** "Cohort file" at the top of each cohort page. One section per
  folder of a provider's cohort file, in this order: Qualification Docs,
  Learning Material, LEISA, Induction, Learner Docs, Attendance Records,
  Facilitation Plans, Learner Evidence, Assessor Reports, Programme Feedback
  Forms, WEM, M&E. Each says what the platform holds, what is missing, and
  links to where the work is done. Nothing is stored twice.
- **Download the cohort file** produces a zip laid out in those folders, for a
  monitor or an auditor: Learner Docs and Learner Evidence have one folder per
  learner, evidence arranged by study unit then learner.
- **Filing a document** that the platform does not produce itself: facilitation
  plans, the induction pack, a meeting's attendance export, an assessor's own
  report, programme feedback forms, monitoring reports, and correspondence
  with the QCTO. Choose the kind and, where it applies, the class session or
  study unit; the kind decides the folder.
- **Learner documents** now also take a signed code of conduct, proof of
  employment, a signed workplace agreement and correspondence (for example a
  letter about non-attendance), filed on the learner's enrolment documents.
- **Attendance from the meeting:** on a class session's register, "Read the
  attendance export from the meeting" takes the CSV or Excel file from Google
  Meet or its attendance add-on; another service's export is read if it has a
  name column (or first and last name columns). Learners are matched by email,
  or by every part of their name in any order. Those found are marked present,
  with the time each was in the call as the note, and everyone else absent;
  anybody in the file not matched is listed. Nothing is saved until the
  register is. **What it depends on:** the
  learners' names on the platform as they appear in the meeting, or their
  email addresses; a participant who joins under a nickname is listed as not
  matched.
- **Assessor reports** are produced, not typed: one per study unit, from the
  Assessor Reports section. Programme, SAQA ID, level and credits; the study
  unit, cohort and modules; the summative and its date; the assessor; each
  learner's workbooks returned, first and second summative results,
  attendance and the assessor's comments. Print it or save it as PDF.
  **What it depends on:** the summative set as a step of the study unit's
  course, and the assessor's comments written with the decision.
- **Work experience:** the cohort page shows each learner against each
  workplace module of the qualification, with the logbook's stage (being
  kept, with the coach, signed by the coach, accepted) and the hours recorded.
  It is read from the logbooks, so it needs the workplace modules loaded with
  the qualification and each learner's logbook opened under Workplace.
- **Archiving:** a cohort's archive carries the documents filed against the
  cohort, in a "Cohort file" folder. They leave the server only with the
  archive that takes the cohort's last learners; until then each archive holds
  a copy and the originals stay. Once archived, a filed document cannot be
  removed from the cohort file, since its record is what a restore puts it
  back against.

## 6i. The administrator's dashboard (8 October 2026)

- **Where:** the home page, for anyone who holds the administrator role. Their
  own learning, if they have any, follows beneath it.
- **Needs you today** counts what is waiting and opens where it is done:
  learners to notify on the LEISA, appeals to acknowledge, submissions to
  assess, class sessions held with no register, logbooks with workplace
  coaches, and decisions sampled for moderation. A tile appears only when there
  is something to do.
- **What it depends on:** a cohort's end date, for the week count and the bar
  showing how far through it is; the induction scheduled as a class session,
  for the LEISA dates; the LEISA target in Settings, for the provider's own
  date; registers taken at each session, for attendance and for spotting a
  learner absent twice running; the facilitator named on each class session.
- **Cohorts being set up** lists cohorts that have not started, with the next
  of the seven steps as a button. A cohort that has started with a step still
  missing (most often the payment) says so on its card under the running
  cohorts instead.

## 6j. Every role's dashboard (8 October 2026)

- **Everyone opens on a dashboard** built for what they do. A person with
  several roles sees one page: every role's counts in one row across the top,
  most urgent first, then each role's sections. An administrator's own
  dashboard comes first, with their other roles beneath it.
- **Everything is a link to the item itself**: a tile opens the one item when
  there is one, otherwise the list of them; each row opens the session, the
  submission, the logbook, the cohort or the learner it names. Where a role
  may not open the working page (a facilitator who does not assess, for
  instance), the link goes to where the work shows instead.
- **Facilitator:** sessions today and this week, registers not taken, their
  cohorts with attendance, workbooks waiting for feedback, learners at risk or
  absent twice running, sittings and inductions coming up. **What it depends
  on:** the facilitator named on the cohort, on its class sessions, or on its
  programme. Since 3 December 2026 a facilitator named on none sees none, and
  is told so; before then every running cohort was shown.
- **Learners at risk, and material not released** (3 December 2026): a learner
  waiting at a step because the earlier work is not finished is the ordinary
  course of a programme and is not listed. A learner who missed a step that
  has since closed, or was absent from the last two class sessions, is listed
  as at risk. A learner who has done everything asked and is waiting only for
  material nobody has released goes under **Needs you today** as "Learners
  waiting for material to be released", opening the cohort's calendar where it
  is released. **What it depends on:** releases planned on the cohort's
  calendar; a step released by date opens on its own on that date.
- **Three kinds of risk** (D93, 3 December 2026), listed under their own
  headings, academic first. **Academic:** missed a step that has closed, or a
  workbook or summative not handed in by its due date. **Administrative:**
  once the cohort has started, enrolment documents the learner has not
  supplied (supplied and waiting to be checked is the provider's move, so it
  does not count). **Behavioural:** absent from the cohort's last two class
  sessions. A learner can appear under more than one kind; the tile counts
  each learner once. **What it depends on:** due dates on the cohort's
  calendar; each learner's enrolment route, which sets the documents
  required. Further administrative and behavioural reasons are for Heidi to
  name.
- **Working in one role** (3 December 2026): a person with several roles
  selects a role badge, or opens a role's introduction and selects **Work as**,
  to see the platform as that role alone: its own dashboard, its own cohorts,
  its own menu. **All assigned roles** returns to the lot; signing out does too.
  For a person with several roles, the roles introduction on Home is folded
  until opened; with one role it is open.
- **Assessor:** summatives and workbooks waiting, oldest first; decisions a
  moderator referred back; reassessments; sittings in the next six weeks.
- **Moderator:** the moderation sample, FISA papers being written or with
  them, appeals on results, moderation packs ready to compile.
- **Learner:** to do now (a class today, work due within a week, feedback to
  read, forms to fill in, enrolment documents still needed), what is open now
  and when it is due, the next classes with the meeting link, results and
  feedback. Their qualification and courses follow beneath, as before.
- **Workplace coach:** logbooks waiting for their signature, the learners they
  supervise, logbooks signed recently, their workplace agreements.
- **Line manager:** the team's progress, capabilities resting on one person or
  no one, overdue courses. **What it depends on:** each team member's line
  manager recorded on their person record.
- **Skills development facilitator:** the LEISA per cohort (the provider's own
  target or the QCTO's limit), learners missing statutory details, learners
  with no induction date, the WSP and ATR, this year's numbers.
- **External verifier:** read only; the cohort files and each cohort's
  readiness for the external assessment, the qualifications offered, and the
  policies and documents library.
- **Platform owner:** every client organisation with its usage, any without an
  administrator, and totals across the platform.

## 6m. People on each programme (9 October 2026)

- **Where:** "People on this programme" on a qualification's Overview, on a
  course and on a programme. An administrator names facilitators, assessors
  and moderators there, with an assessor's or moderator's registration number
  and its expiry for that programme. Since 3 December 2026 a study unit's
  people are named on the qualification's Overview too: choose the study unit
  under **For**, and the person is listed there "for SU1 only". The study
  unit's own page shows one line naming them, and nothing where nobody is
  named for the unit.
- **Inheritance:** a study unit uses the qualification's people for each role
  until it names its own for that role.
- **What it depends on:** the person holding the role first (People: the
  Facilitator, Assessor or Moderator role). Only people holding it are
  offered.
- **What it changes:** the new-cohort form and the class-session form offer
  the programme's facilitators first; the cohort page shows its facilitator,
  with Change; a facilitator's dashboard covers their cohorts; an assessor's
  and a moderator's dashboards list their own programmes' work first.
- **Staff see only what they are assigned to (10 October 2026).** A person
  whose staff roles are only Facilitator, Assessor or Moderator sees only the
  programmes they are named on here, the courses beneath them, the cohorts
  running them, and the learners on those. This covers every list (courses,
  qualifications, cohorts, the tracker, readiness, EISA, FISA, appeals,
  grievances, reassessments, reports, captures) and every page of one
  programme, cohort, submission or learner: typing an address does not get
  round it.
  - An assessor's queue holds only the programmes they are named on as
    assessor; a moderator's only those named as moderator.
  - A facilitator also reaches the cohorts they facilitate or take a class
    session for, without being named on the programme, and any course they
    made themselves.
  - Anyone who also holds Administrator, Administrator View, Skills
    Development Facilitator or External Verifier sees the whole provider.
  - **What it depends on:** every facilitator, assessor and moderator named
    on their programmes before they start work. Somebody named on nothing
    sees nothing of anybody else's, and a page they cannot open says why.
    Their own learning is untouched.

## 6l. Facilitation plans and feedback questions (9 October 2026)

- **Facilitation plan:** on each class session's page, under the register,
  the facilitator writes the agenda, the resources and the proceedings. "Open
  the plan" prints it, or saves it as PDF, with the rest filled in from the
  record: the programme, cohort, date and time, facilitator, venue or meeting
  link, study unit and its modules, the workbooks handed out or in, learners
  in attendance, apologies (from the register's Excused marks and their
  reasons), and the next lecture.
- **In the cohort file:** each lecture with a plan written on the platform is
  listed under Facilitation Plans; a lecture held with neither a written nor a
  filed plan is listed as missing.
- **What it depends on:** the register taken; the session's study unit and
  workbooks set on the class session; the facilitator named on the session or
  the cohort.
- **The course's own plan (16 December 2026):** while a lecture's agenda and
  resources are empty, the form is filled in from the course's facilitation
  plan for that lecture, and says so. Nothing is kept until you save. The
  platform finds the plan by number: file each plan as a **Facilitation plan**
  document against the qualification, the study unit or the course, with
  **FP** and the lecture number in its file name or title (`SU2 FP10.docx`,
  `FP 3`, or "Lecture 3"), matching the lecture numbers on the cohort's
  sessions. The plan must be a Word file whose table labels its rows
  **Agenda**, **Facilitator Resources** and **Proceedings** (the planned
  running order), as Curiosa's FP template does. The planned proceedings go
  into the agenda as the running order; the proceedings box stays for what
  actually happened.
- **Programme feedback questions:** Settings, "Programme feedback". The
  provider's own questions, each answered by a rating or in writing, and its
  own rating scale, lowest point first (for example four points from
  "Strongly disagree" to "Strongly agree"). Saving makes a new version: forms
  already sent keep the questions they asked, and a question whose wording is
  unchanged keeps its answers together across versions.

## 6k. Seeing the platform as someone else (9 October 2026)

- **People, "See the platform as …":** one button per role, each opening the
  platform exactly as the first active person in that role sees it. A
  person's own page has the same button for that person.
- **Nothing can be changed while looking.** "Stop viewing" at the top returns
  to the administrator's own view; it also ends on its own after two hours.
  Every look is recorded in the audit trail.
- **What it depends on:** at least one active person in the role; a role
  with nobody in it has no button.
- **From a cohort** (D106, 6 December 2026): beside the cohort's name, choose
  one of its learners and **View as this learner** to see how a learner finds
  their way through the platform. A learner invited and not yet signed in can
  be viewed too; a suspended one cannot.

## 6z. Quality Assurer, Instructional Designer and Guest (17 November 2026)

Three roles a provider gives on the person's page, like any other.

- **Quality Assurer.** Reads every record and changes none. Under Reports: the
  **Audit trail** (filter by person, action and dates; **Download** gives a
  spreadsheet of up to 10,000 rows), **Staff credentials** and **Compliance
  holds**.
- **Staff credentials** lists everyone named on a programme as facilitator,
  assessor or moderator, with their registration: valid, expiring within 60
  days, expired, or missing. The provider must record each person's
  registration number and expiry date on the programme's People list for this
  to be right.
- **A compliance hold** is placed on a qualification or a cohort, with a reason.
  While it stands, no assessment decision, certificate or Statement of Results
  can be issued for the learners it covers. The Quality Assurer lifts it and
  must say what was resolved. Both are in the audit trail.
- **Instructional Designer.** Builds, verifies and publishes qualifications,
  courses, papers and competencies, and may use the AI extension. Sees no
  learners, cohorts, people or marks.
- **Guest** (for example a QCTO or Quality Partner verifier). Must have an
  access end date: 30 days from when the role is given, changed on their person
  page under **Access ends on**; it cannot be cleared. On that date they are
  signed out and cannot sign in. A guest sees only qualifications the provider
  has marked **Open to guests** on the qualification's page, as a learner would
  see them, without answers, discussions or anybody's records. Close a
  qualification to guests when the visit ends.

## 6y. Introductions, and Facilitator / Assessor as one role (17 November 2026)

- **The introduction:** Home opens with who the person is on the platform and
  "What you can do here", each item a link. Someone with one role, or working
  in one, sees its introduction open; someone with several sees one folded
  introduction per role. It can be folded away on the page.
- **Facilitator and Assessor as one role:** Settings → Roles → "Facilitator
  and Assessor are one role". Off by default. On, the two show as one role,
  "Facilitator / Assessor", with one introduction and one box on a person's
  roles; giving it gives both, and the box carries the assessor's registration
  number. Switching it on gives everyone who holds one of the two the other.
  Switching it off takes nothing away: people keep both, now shown apart.
- **What the provider must decide:** whether its facilitators also assess. A
  provider with facilitators who may not assess leaves the setting off.

## 6x. Working in one role (30 October 2026)

- **Who sees it:** anyone holding more than one role. Their roles show as
  badges under their name on **Home**.
- **Choosing a role:** select a badge. The person then sees and does only what
  that role allows: its dashboard, its menu and its pages. A line at the top of
  every page says which role they are working in.
- **Changing role:** go back to **Home** and select another badge.
- **All assigned roles:** the button beside the badges, or in the line at the
  top of any page, returns to every role.
- **Signing out** ends the choice. The next sign-in starts with all roles.
- **While the role changes** (3 December 2026): the button reads
  **Switching…** and cannot be pressed again. It can take a few seconds; wait
  for the page to change rather than selecting again.
- **A role given while working in one role** (D81, 2 December 2026): the choice
  is cleared, and the person sees all their roles on their next page, with no
  need to sign out.
- **The shorter menu is the choice, not a fault** (D83): while working in one
  role, the other roles' pages are hidden from the menu. The line at the top
  of every page says so.
- **Read-only stays read-only:** a person with the Administrator View role
  cannot change anything whichever role they choose.

## 6ah. Searching the dictionary (3 December 2026)

- Singular and plural find the same entries: "credits" finds Credit.
- The order: the term itself, then terms that start with the word, then terms
  with a word starting with it, then terms containing it, then entries whose
  definition mentions it. Alphabetical within each.

## 6w. A provider's look: name, colours, logo and pictures (28 October 2026)

- **Where it is set:** Settings → Branding, by the provider's administrator.
- **What can be set:** the name shown everywhere; the main colour (header bar,
  main buttons); the accent colour (highlights, progress bars); the page
  background (the tint behind the white panels, or empty for the platform's
  light grey); the logo (also the browser-tab icon); a picture and a line for
  the sign-in page; a character for empty screens and the next button; the
  **typeface** (1 December 2026): the platform's own, or Montserrat headings
  in the main colour with Open Sans text.
- **The name on screens and the legal name are separate.** Branding changes
  the name people see. Certificates, Statements of Results, EISA
  registrations and the enrolment form carry the provider's registered legal
  name, which is changed only by the platform operator, once the provider is
  registered under it.
- **What the provider must have:** its colours as six-character codes (for
  example #0A2B65) and its logo as a PNG or SVG with a transparent background.
  A square logo or icon works best in the header and the browser tab; the full
  emblem suits the sign-in page.
- **Curiosa Foundation (1 December 2026):** main colour Navy #0A2B65, accent
  Copper #CB876E, page background Blush #FBF3F2 (checked against the Logo
  Guide), the official book icon as the logo, the tree of lifelong curiosity
  in the Foundation's colours on the sign-in page, the recoloured mascot, and
  Montserrat with Open Sans. The legal name stays Curiosa Academy until the
  Foundation is registered as a learning provider.

## 6v. Live classes in the LMS classroom (23 October 2026)

- **How live classes are held (29 October 2026):** Settings → Live classes →
  **How your live classes are held**. Choose one usual way: **In the LMS
  classroom**, **Google Meet**, **Microsoft Teams** or **Another meeting
  link**. The schedule, reminders, register and class record stay in the LMS
  whichever way is chosen. Without a connected account (below), Meet and Teams
  work by pasting the link on each session and uploading the attendance export
  afterwards.
- **Connecting Google Meet or Microsoft Teams (29 October 2026):** Settings →
  Live classes → **Google Meet and Microsoft Teams** → **Connect**. Connect one
  account per service for the whole organisation, not one per person: every
  class's meeting is created in it, so use an account the organisation keeps
  (for example a classes or training mailbox), not a member of staff's own.
  - **What the provider must have:** Google Workspace for Meet, or a Microsoft
    365 work or school account with Teams. A personal Microsoft account cannot
    be connected: Microsoft does not give attendance reports to personal
    accounts. A Microsoft administrator may have to approve the LMS for the
    organisation before the connection goes through.
  - **The meeting is created** when a session is added or moved to the Meet or
    Teams way, if it is online and has no link. The save message says whether
    it was created. A session added from an imported roll-out schedule, or one
    whose meeting could not be created, gets its meeting in the daily run a
    week before the class, before the class notice goes out. A link pasted on
    the session is always used in its place.
  - **Who may join without asking** is decided by the connected account's own
    Google or Microsoft settings, not by the LMS. Check them before the first
    class, so learners from outside the organisation are not left waiting.
  - **Attendance:** after the class, open the session's register and select
    **Read attendance**. Learners in the call for the provider's share of the
    class (Settings → Live classes) are marked present, those below it absent
    with their minutes in the note, and names that match no learner are
    listed. Check the register and save it. Meet gives names only, so learners
    must join under the name they are enrolled with; Teams also gives the email
    address they signed in with. Microsoft keeps attendance for a year; read it
    well within that.
  - **Disconnecting** stops new meetings being created; meetings already
    created keep their links. To withdraw the access completely, also remove
    the LMS from the account's list of connected applications.
  - **What the server operator must set up first:** an application registered
    with Google and with Microsoft, and its client id and secret in the
    server's settings (`GOOGLE_MEET_CLIENT_*`, `MICROSOFT_TEAMS_CLIENT_*`; the
    scopes and the callback address are in `.env.example`). Without them the
    card says the service is not set up on the server. Google must verify the
    application before accounts outside the operator's own test users can
    connect it.
- **One session held another way:** open the session from the cohort's
  schedule → **How this session is held**. Choose another way, or paste a
  meeting link (a link on the session is used in place of the classroom). The
  add-a-session form offers the same choice.
- **Room in the classroom:** the classroom is shared by every provider on the
  platform, so it holds only so many classes at once. The platform operator
  sets the deployment's limit (`CLASSROOM_CAPACITY`, from a load test of the
  media server) and may give each provider an allowance on the Platform page
  (empty: any free place; 0: the classroom is not offered). A class is checked
  when it is booked: if there is no room at that time, the LMS says so and the
  class is held another way or at another time. An imported roll-out schedule
  is saved whole; classes without room are set to a meeting link and counted
  in the message. Settings → Live classes lists any classes from today on that
  no longer have room (after an allowance is lowered, for example).
- **Classes without a start time** cannot be checked for room. A class without
  an end time is counted as two hours long.
- **Cameras and attendance:** Settings → Live classes. Choose audio and video
  (cameras allowed, off by default for learners) or audio only, and the share
  of a class a learner must attend to be counted present (75% to start).
- **Which sessions it holds:** every online session on a cohort's schedule
  held the classroom way (the provider's usual way, or the session's own) and
  without an outside meeting link. Nothing has to be marked; an imported
  roll-out schedule is ready as it stands.
- **What the provider must have:** a media server for the platform (set up by
  the hosting provider); start and end times on every class, since the lobby,
  the reminders and the register are worked out from them; a facilitator named
  on each session.
- **Reminders:** a week ahead (with a calendar invitation in the email), the
  day before, and fifteen minutes before. Each goes to the notifications list,
  to the person's email, and to their LMS mailbox if they have one.
- **Who may enter:** the cohort's current learners and its staff. The named
  facilitator, or any staff member who manages sessions for the cohort, hosts
  the class; a stand-in can open and run it. Nobody else, whatever link they
  hold.
- **The lobby:** learners can come in fifteen minutes before the start and wait
  until the facilitator opens the class.
- **In the class:** voice, cameras where allowed, the facilitator's shared
  screen, chat, raised hands, and Low data (voice only) for learners on mobile
  data. The facilitator can mute one person or everyone, lower a hand, remove
  someone, keep notes, and end the class.
- **The register:** filled in when the facilitator ends the class, from the
  media server's record of who was in it and for how long: present at the
  provider's share or more, absent below it, minutes in the note. Anybody
  already marked by a person (excused, say) is left as marked. The facilitator
  is asked to check the register and save it; until then it says it was filled
  in from the classroom.
- **Polls:** the facilitator asks a question with two to six answers. Each
  learner answers once; the facilitator sees the answers come in, and the
  class sees the results when the poll is closed. Kept with the class.
- **The whiteboard:** the facilitator shows a shared board on the stage and may
  let learners draw on it. It is not kept once the class ends.
- **Breakout groups:** the facilitator splits the learners in the class (at
  least two) into groups, each in a room of its own, and can visit any group.
  A learner who drops out goes back to the same group. Chat in a group stays in
  that group. Time in a group counts as time in the class. **Bring everyone
  back** returns them all.
- **Ended by mistake:** the facilitator can open the class again from the same
  page; the register is filled in again when it next ends.
- **Programme attendance target:** Settings → Live classes. The share of
  sessions a learner must attend over the whole programme (Curiosa: 90%).
  Learners below it on the sessions held so far are marked on the cohort's
  attendance. Leave it empty for none.
- **What is kept:** the chat, the polls, the facilitator's notes and the
  register. No sound or picture of the class is stored.
- **Transcribing classes (26 October 2026):** Settings → Live classes →
  "Transcribe classes". Needs the transcriber on the media server. Before
  switching it on, the provider's learner agreement must say that what is said
  in classes is transcribed for the notes and the voice deleted once the notes
  are published, and the Information Officer should approve that notice.
- **The notice:** every participant sees it once, before their first class, and
  acknowledges it; the acknowledgement is kept as evidence. A line saying the
  class is transcribed stays visible during every class.
- **After the class:** each person's voice is transcribed on the media server,
  usually within the hour. The facilitator is told when it is ready, opens
  **Check the class notes**, corrects any misheard line, writes the summary or
  has their AI extension draft it, and selects **Publish the notes**. Publishing
  deletes the voices; only the text is kept. A facilitator without an AI
  extension writes the summary themselves.
- **Class notes for the cohort (26 October 2026):** once published, a class's
  notes (summary, the facilitator's notes, the full transcript, polls and chat)
  are listed under **Class notes**: on the cohort page for staff, and on the
  learner's dashboard and qualification page. The cohort's learners are told
  when notes are published. Each learner sees their own attendance on the
  notes; chat said in a breakout group is shown only to that group. The page
  prints or saves as a PDF. Nobody but the cohort's learners and staff can open
  it, and learners see nothing before the facilitator publishes.
- **Learners need:** a laptop, phone or tablet with a current browser, and
  earphones with a microphone.

## 6u. Occupational skills programmes (23 October 2026)

- **Where:** **Learning → Skills programmes**, a list of its own beside
  Qualifications. Each list says how many of the other kind there are.
- **What a provider needs:** the two QCTO documents a skills programme is
  founded on: the **Skills Programme Document** (with its SP number, such as
  SP-220320) and its **Curriculum Document**, as PDF or Word. No assessment
  specification: a skills programme ends in a FISA that the provider sets,
  conducts and moderates.
- **Adding one:** Skills programmes → Add a skills programme → From its
  documents. Choose both files and read them. The platform shows the title,
  SP number, curriculum code, level, credits, duration, OFO code, quality
  assuring body, entry requirements, registration dates, last date for
  enrolment and achievement, related qualification, purpose, modules and exit
  level outcomes, for checking. Nothing is written until the skills programme
  is created. A skills programme can also be added by hand.
- **After that:** it is built and delivered as a qualification is: study
  units, workbooks and assessments, cohorts, marking. Its page shows its
  duration and last dates; its readiness does not ask for an assessment
  specification.
- **A skills programme whose curriculum belongs to a full qualification
  already on the platform** is attached to that qualification, as a part
  qualification is, and takes its modules from it.
- **Not yet:** reading a skills programme from a folder; add it from its two
  documents instead.
- **Both QCTO layouts are read (17 November 2026):** the earlier one
  (SP220320, details numbered 1 to 13) and the 2021 OQSF template
  (SP-260508, sections 1.3 Title Descriptor to 7.x Exit Level Outcomes, with
  module and topic codes written in full, such as 900537-000-00-KM-01-KT01).
  Where a curriculum gives one module two codes, the platform files it under
  the code its module list gives and says so on the import screen: check it
  against the document.
- **The alignment document** need not name an Exit Level Outcome per study
  unit. A Word or Excel document that calls itself an alignment document and
  lists modules under at least two study units ("Study Unit 1" in one cell,
  its name in the next, then "KM-01 (KT01, KT04)") is read as one, whatever
  kind it was uploaded as. A module may be named in several study units
  against different topics; that is not reported as a fault. A schedule
  further down that names study units again does not create more.
- **Folder size:** a folder of up to 250 MB can be uploaded in one go.
- **File names in the material folder** may use spaces or underscores.
  Recognised, among others: Workbook, Summative Assessment, Assessor Guide or
  Memo (withheld from learners as a memorandum), FISA (filed as summative and
  withheld from learners), Learner Handbook, and slides (.pptx, filed as
  teaching material). Anything not recognised is listed as "other" for a
  person to re-file, and "other" can be seen by learners: an answer guide must
  carry "Assessor Guide", "Memo" or "AG" in its name.
- **Build** needs study units. Before the alignment document has been read it
  says so and builds nothing.
- **Where material goes when its name gives no study unit (17 November
  2026).** Upload the alignment document before the folder, or include it in
  the folder. Then:
  - a file named by module and topic ("RPL KM1 KT1.pptx") goes to the study
    unit the alignment document gives that topic;
  - a workbook, summative, assessor guide or theory guide is read for the
    modules and topics it names, and goes to the last study unit they cover,
    so it comes after what it covers. Where that is more than one study unit
    the review screen says "Check this";
  - anything named FISA, and handbooks and matrices, stay with the
    qualification.
  The review screen states, for every file, where it goes and why, and counts
  them per study unit ("Where they go"). Check the "Check this" lines before
  you commit.
- **Answer guides** may set their answers out as a table, or one per line:
  "Q1. … Correct Answer: FALSE" and "Q2. … Correct Option: B)". A paper and
  its guide are paired by name, ignoring the words that only say which half
  is which ("Summative_Assessment_1_X" with "Summative_Assessor_Guide_1_X").
- **Removing a qualification:** the red "Remove this qualification…" button
  at the top of its page. Changed 2 December 2026:
  - **Remove** is possible while no learner has handed anything in under it:
    no assessment submission, Statement of Results, certificate, EISA
    sitting, recognition of prior learning, workplace agreement or logbook,
    credit transfer, module exemption, moderation report or appeal.
    Enrolments and cohorts with none of these are removed with it, counted
    on screen first. You type the title and give a reason; the reason is kept
    in the audit trail. Removing cannot be undone.
  - **Retire** is offered always, and is the only choice once learners have
    work. A retired qualification is hidden from the lists and takes no new
    cohorts; every record is kept. It is listed under **Retired** at the foot
    of Qualifications (or Skills programmes), and **Restore to the lists** on
    its page puts it back as it was. The reason is kept in the audit trail.
- **Deleting or cancelling a cohort** (2 December 2026): the red "Delete or
  cancel this cohort…" button at the top of the cohort's overview, for
  anyone who manages cohorts.
  - **Delete** is possible while nothing has happened on the cohort: no
    attendance marked, no class held in the classroom, no lesson done, no
    work handed in or started, no certificate, appeal or moderation report,
    no LEISA sent to the QCTO, and not archived. This is the way to start
    again after a mistake in planning. Everything set up for it goes with
    it, counted on screen first: the learners' places, the enrolments it
    made for them (an enrolment another cohort of theirs still needs is
    kept), class sessions, calendar items, filed documents, feedback forms
    and LEISA drafts. You type the cohort's name and give a reason; the
    reason is kept in the audit trail. Deleting cannot be undone.
  - **Cancel** is offered always, and is the only choice once something has
    happened. A cancelled cohort takes no one new and leaves the running
    lists; every record is kept. **Restore it** on its page puts it back as
    it was.

## 6ag. The workplace coach's page for a learner (18 November 2026)

- **Where:** Work experience → **Your learners** → a learner. The coach sees
  only learners whose workplace agreement names them.
- **What the provider must have in place:** a workplace agreement naming the
  coach, and a logbook opened for each work experience module. The
  observation checklist is drafted from that logbook's work activities, so a
  curriculum imported with its work activities gives the coach a ready list.
- **Who is told:** the learner's facilitators and assessors are the people
  named on the learner's programme (People on the qualification) and the
  facilitator of each cohort the learner is in. If nobody is named, a coach's
  message is refused with a note to ask the provider, so name them before the
  workplace phase begins.
- **What a signature means:** the coach's name, the time and a fingerprint of
  what was recorded. A signed record cannot be changed; a correction is a new
  record.
- **Who reads what:** the learner reads the signed checklists, testimonies and
  readiness feedback about them. A coach's message to staff is not shown to the
  learner unless the coach ticks that the learner should take note of it too;
  then the learner sees it and is told (Roland, 19 November 2026).

## 6af. When names do not say what belongs with what (18 November 2026)

- **Naming conventions still help most** (section 2): a paper and its guide
  named alike are paired at once.
- **When they are not followed,** the build links what it can by content: a
  guide that answers a paper's question headings under the same words is
  taken as its guide; an answer headed with a question's words is taken as
  its answer; a file whose name says nothing is read and filed as a guide,
  workbook or summative where its text plainly is one.
- **Each such link is listed** on the qualification's check page with its
  reason. Confirm it once. Where two guides are equally likely, or none is
  clearly right, nothing is guessed and the paper is listed as needing a
  person.
- **Headings help:** number each question with its title on its own line
  ("1.1 Critical Analysis of RPL Intent:") and head its answer in the guide
  with the same number and title ("1.1 Critical Analysis of RPL Intent (Model
  Answer)").

## 6ae. Moderation Reports, and locking for external verification (17 November 2026)

- **Where:** Assessment → **Moderation reports**. A moderator starts a report
  for a qualification or cohort they are named on as moderator.
- **Figures:** drafted by the platform from the decisions and moderation in
  that scope (decisions, sampled, moderated, endorsed, referred back,
  overridden, and the same per assessor). They are fixed when signed.
- **Findings and recommendations:** written by the moderator, saved as a
  draft as often as needed. Findings are required before signing.
- **Sign off:** records the moderator's name, registration number (taken from
  the programme's People where it is recorded there, and changeable), the time
  and a fingerprint of what was signed. It cannot be undone.
- **The lock:** signing locks every moderated decision the report covers. No
  further assessment decision or moderation can be recorded on that work.
  Record each moderator's registration number on the programme's People, so it
  appears on the report.
- **External verifier and Quality Assurer:** read every signed report, its
  figures, signature and the decisions it locked.

## 6ae2. Releasing a cohort's summative results (16 December 2026)

- **Held:** a learner on a cohort does not see a summative result, or hear of
  it, until the cohort's results on that assessment are released. Workbooks
  are never held. A learner on no cohort sees a settled result at once.
- **Released by the platform:** once every learner's decision is settled
  (finalised, or confirmed by a moderator) and 21 days have passed since the
  first hand-in, the platform releases them with its morning run, once a
  day. Allow for internal moderation
  within those 21 days.
- **Released by you:** the cohort's **Results** page lists each summative
  waiting, how many decisions are settled and the date it goes. **Release
  results now** releases it early (needs permission to manage sessions). A
  result still with the moderator stays held until it is settled.
- **What a release does:** tells each learner, by message and email, and sends
  the cohort the feedback form for that assessment (open 48 hours). Both
  happen once, however the release came about.

## 6ad. Choosing decisions to moderate (17 November 2026)

- **Where:** Moderate → **All decisions, to choose a sample**.
- **What it shows:** every assessor's decision on the programmes the moderator
  is named on, latest first, narrowed by cohort, qualification or assessor,
  with whether each is in the sample and how it was moderated.
- **Choosing:** tick decisions and add them to the sample; they join the
  moderation queue beside those the platform chose at random, marked "Chosen
  by the moderator".

## 6ac. Observations of a learner (17 November 2026)

- **Where:** the learner's page under People, **Observations**.
- **Who:** facilitators and assessors log them for the learners on their
  programmes, and administrators for any; a Quality Assurer reads them.
- **Each one:** what it is about (behaviour, progress, attendance or other),
  the date observed, the cohort where relevant, and the note.
- **Not shown to the learner.** They are staff notes. Under POPIA a learner
  may ask for the personal information held about them; a provider answers
  that request as it does for any record.
- **Kept apart from Conduct**, which is the disciplinary process with its
  hearings and warnings.

## 6ab. Announcements to a cohort (17 November 2026)

- **Where:** the cohort's page, **Announcements**. A facilitator posts to the
  cohorts they are named on; an administrator to any.
- **What happens:** every learner still in the cohort gets it as a
  notification, and by email as well when "Send it by email as well" is
  ticked (it is, by default). It stays listed on the cohort's page, and each
  opens on a page of its own, which the notification links to.
- **Needs:** the platform's email set up, for the email copy.

## 6aa. Starting from the folder, through to learners (17 November 2026)

- **Where to start:** Qualifications (or Skills programmes) → Add → **From
  its folder** (recommended). Choose the whole folder.
- **What the folder should hold:** the qualification's own documents (at
  least its curriculum document; with it the SAQA qualification document and
  assessment specification, or for a skills programme its Skills Programme
  Document), its alignment document, and its material in any sub-folders.
  These are recognised by name or, failing that, by what they say: "SAQA
  118709.pdf" and "…AssessmentSpecificationsDocument.pdf" are both found.
- **What happens:** the review screen shows the qualification as read, its
  modules, where every file goes and why, and anything to check. On commit the
  platform creates the qualification (or, for a part qualification, attaches
  it to its full qualification and takes its modules), its study units, files
  and places every document, captures the papers and lays out the steps, all
  in draft. No AI is needed. A folder without the qualification's own
  documents still needs an AI extension or a `_control/blueprint.json`.
- **Already on the platform:** a folder whose SAQA ID or curriculum code is
  already held creates nothing; the review screen says so. Open that
  qualification and upload the folder there to add material, or remove it
  first to replace it.
- **No title in the documents:** it is named after the folder, and the review
  screen says so. Change it on its page.
- **After it is built**, the qualification's page shows eight steps: the
  curriculum, study units, material, built, checked and live, then **People
  named** (a facilitator, an assessor and a moderator on the programme),
  **A cohort** ("Start a cohort" opens the form already set to this
  qualification) and **Learners** in its cohorts. Material reaches learners on
  their cohort's schedule. A cohort can be started before the qualification
  is live.
- **A study unit with no papers of its own** is accepted when its modules'
  criteria are assessed in another study unit's papers (for example SU1 and
  SU2 assessed together in a summative after SU2); the check page says where.

## 6t. Finding your way: the menu, Find a page and recent pages (19 October 2026)

- **On a laptop:** one row across the top: the provider's name (links to
  Home), the menu headings, then Find a page, notifications, the AI switch
  where set up, and the person's initials (their account and Sign out).
- **People and Settings** (D80, 2 December 2026): **People** is its own link
  beside Home, for staff and learners alike; **Settings** is the first item
  under Management.
- **Find a page:** press Ctrl+K or "/" (or select the magnifier) and type a
  few letters of the page; the letters need only appear in order, so "eisr"
  finds EISA readiness. Arrow keys choose; Enter opens.
- **Recently opened:** the last five pages a person used, first in Find a
  page and in the phone menu. Kept in that browser only.
- **On a phone or tablet:** the **Menu** button opens the whole menu, each
  heading folded until opened, the account at the foot. Since 19 November
  2026 this applies to any screen narrower than 1280 pixels, so a small
  laptop window shows the Menu button too; the words "Find a page" and
  "Notifications" appear beside their icons from 1536 pixels.
- **Shortcuts on Home (19 November 2026):** a pane of buttons under "On this
  page". An administrator always has New cohort, Add people and Load a
  qualification; after them come up to four pages the person has recently
  opened from the menu, for example Skills programmes after working on one.
  Like Recently opened, these are remembered in that browser only, so a
  different computer starts with the fixed buttons alone.

## 6s. The pre-assessment checklist (19 October 2026)

- **Where it is set:** Settings → Pre-assessment checklist. The provider's
  introduction, statements (each with a short explanation) and declaration.
  It starts with ten statements drawn from the SETA and QCTO assessment
  guidelines, and is off until switched on.
- **What a learner sees:** at the top of each study unit, until completed.
  Every statement must be ticked before the declaration can be agreed to.
  Until then every step of the unit says it opens once the checklist is
  completed.
- **The record:** the statements and declaration as the learner confirmed
  them, with the date and the address they confirmed from. Staff viewing the
  learner's unit see whether it is done.
- **What it depends on:** the qualification being built as study units; a
  course that is not a study unit does not ask for it.

## 6r. Discussion boards (14 October 2026)

- **Where:** **Learning → Discussions** lists every board a person may use. A
  board is also linked from each course and study unit page (learner and
  staff) and from beside a workbook.
- **One board per course**, and so one per study unit. The learners enrolled
  on it read and post, with the facilitators, assessors and moderators named
  on its programme (6m). Administrators see every board.
- **Posting:** anyone on the board can start a discussion or reply. Posts by
  staff are marked "staff". Everyone who has posted in a discussion is
  notified of a reply. Every learner on the course is notified of a
  discussion a member of staff starts, which is how a facilitator puts a
  reflection question to the class.
- **Moderating:** staff can pin a discussion to the top, close it to replies
  and remove any post; a learner can remove their own. A removed post stays
  on the record: staff still see its words, learners see that it was
  removed. Removing the first post removes the discussion. Each of these is
  written to the audit log.
- **What it depends on:** learners being enrolled on the course, and staff
  being named on the programme.

## 6q. Workbooks online: answering, marking and returning (14 October 2026)

- **The learner:** opens a workbook from the study unit. Answers save as they
  are typed. A bar at the top counts the questions answered; written answers
  show a word count; a question asking for a file takes images, video, audio,
  PDF and Office documents (limits: image 10 MB, document 50 MB, audio
  100 MB, video 500 MB). The assessment's instructions, the step's guidance
  and its due date (from the cohort's timetable) sit above the questions, and
  the study unit's theory guide and material are listed beside them, each
  opening in a new tab.
- **Handing in:** the declaration is ticked and the workbook handed in. The
  page says how many questions are still unanswered first. Once handed in it
  cannot be changed, and opening it again shows it as handed in.
- **What the platform marks:** multiple choice, true or false, multiple
  response and matching questions, against the correct answers recorded for
  them, as the workbook is handed in. An answer counts only when it matches
  exactly. Written answers, files and true or false with a justification go
  to a person.
- **The facilitator or assessor:** finds it under **Workbooks to mark** on
  their home page. The marking screen shows the platform's marks (the
  learner's choice beside the correct answer, and any feedback written for a
  right or wrong answer), the learner's written answers with the marking
  guidance and any marking matrix, and the files handed in. Marks and
  comments save themselves a moment after they are typed. Changing a
  platform mark keeps both figures; a reason can be given, and the change is
  written to the audit log. The totals at the top separate the platform's
  marks from a person's.
- **Returning it:** once every question has a mark, the overall comment is
  written (kept in the browser until it is sent), any voice note, video or
  marked-up document attached, and the workbook returned. The learner is
  notified, and from then sees the marks and comment under each answer, the
  section comments, the overall comment and the files. A workbook still
  being marked shows the learner nothing of its marks.
- **Another attempt:** offered to the learner once the last attempt is
  returned, within the assessment's attempt limit.
- **Messaging the learner:** **Message the learner** on the marking screen
  opens a message in the platform's mail, addressed and titled, for staff
  with a platform mailbox; for staff without one it opens an email in their
  own mail program.
- **What it depends on:** the correct answers being recorded for every
  chosen-answer question (captured from the answer guide, or entered by
  hand); the facilitator or assessor being named on the programme (6m); a
  platform mailbox for messaging inside the platform.

## 6p. A learner's appeals and concerns (12 October 2026)

- **Where:** **Assessment → Appeals and concerns**, the link under Results and
  feedback on a learner's home page, and **Appeal this result** on each decided
  summative result.
- **What a learner can do:** appeal a result (the result, its date and the
  cohort are filled in), appeal an assessor's conduct, or raise a concern
  (a grievance). Each lists its status, and the outcome and reasons once
  given, with any note staff mark as visible to the learner.
- **Deadlines:** an appeal is lodged within two working days of receiving the
  result; after that the learner gives a reason for the late appeal. A
  concern is acknowledged within two working days.
- **Notifications:** administrators are told when one is lodged. The learner is
  told when it is acknowledged and when it is decided.
- **What it depends on:** the learner being on a running or planned cohort;
  appeals are filed against a cohort. A learner lodges in their own name only;
  staff lodge for a learner from the learner's page under People.

## 6o. Accepting a suggestion with Tab (12 October 2026)

- **What it does:** where a field shows a suggested value in grey, pressing
  **Tab** in the empty field fills it in. Press Tab again to move on. Hovering
  over the field says so.
- **Where:** the payment reference, class session start and end times, a
  FISA's title, duration, marks, pass mark and practical component, a new
  cohort's name and code, an EISA sitting's name, what may be brought into a
  supervised sitting, a new programme's title, a template's name, a workplace
  coach's designation, a person's suggested mailbox address, the AI model, and
  each standard word on What you call things.
- **Where not:** grey text that is an instruction ("Reason, if refusing") or
  an invented example of a code or address ("KM0101", "https://…"). Type those.
- **Check what Tab fills:** an example such as the payment reference is filled
  exactly as shown. Change it to the real value.

## 6n. Administrator View (10 October 2026)

- **What it is:** a role, chosen on a person's page under Roles, for somebody
  who needs to see the platform working and must not change it, such as a
  hosting contact or an owner checking quality. They see every screen an
  administrator sees, including "See the platform as …".
- **Nothing can be changed.** A line at the top of every page says so, and
  every save button is shown greyed out. The refusal is the database's own,
  so it holds on every screen, including ones added later.
- **What they can still do:** sign in and out, change their own password and
  language, and mark their own notifications read.
- **What they do not see:** the health, disability or financial reasons
  behind a learner's support arrangement (the arrangement itself is shown),
  and they are not told of disciplinary matters. They cannot switch on the AI
  extension.
- **Held with another role,** it still makes the person read-only. Give it
  on its own.

## 6c. The steps of a cohort, and finding your way (8 October 2026; changed 4 December 2026)

- **Each step is its own page** (job sheet D74; order set by the learner's
  life cycle, D99, 4 December 2026): in two parts. **Plan delivery:** Learners
  (with the LEISA), Calendar, Class sessions, Induction. **Administer the
  programme:** Running it, EISA, Archive. The cohort's own page is an overview
  with one line per step. Attendance and results, and the cohort file, are
  linked beneath the steps on every page.
- **Induction** holds the induction sessions on the cohort's calendar and the
  welcome that gives each learner access (a link to set a password). An
  induction is a class session of the kind **Induction**; add it under Class
  sessions, or let the roll-out upload make it.
- **Running it is a state, not a step to finish** (D96): from the start date
  until the archive it shows as under way (↻). Its page lists every cohort
  running now, each a way into its day-to-day work.
- **EISA** holds the cohort's external assessment dates (registration closes,
  EISA date, a note), entered by the provider from the assessment quality
  partner's letter, with links to the registration list and to readiness, and
  the mock EISA sessions (class sessions of the kind **Mock EISA**). From 90
  days before the EISA date until it is sat, the next-step line points here.
- **Payment is not a step** (Heidi, 4 December 2026): the invoice and payment
  for each cohort are recorded under **Learners & cohorts, Payments**, choosing
  the cohort from a list. Nothing on the cohort waits on it.
- **Class sessions tick themselves** when the calendar's roll-out upload has
  made them.
- **The bar at the top of every cohort page** names the steps. Each is
  ticked from what the platform holds, never by hand. Pointing at a step says
  what it holds; the mascot's line beneath says the one next thing, with a
  button to it.
- **When a step counts as done** (changed 5 December 2026): Learners, when
  every place booked is filled and, for a qualification, every learner's
  LEISA is submitted to the QCTO; Calendar, when anything is dated or
  released (or the cohort has everything open); Class sessions, when any is
  scheduled; Induction, when the cohort is activated and an induction's
  register is taken; EISA, when every learner's outcome is recorded; Running
  it and Archive, when the cohort's evidence archive has been checked.
- **How this works:** under most headings, a folded list of the steps that
  part of the page involves.
- **On this page** (changed 3 December 2026): on a wide screen, every page
  with more than one section lists its sections down the left margin, with
  the one being read marked. On a narrower screen, long pages (a cohort, a
  person, a FISA instrument, readiness, records, enrolment notifications, a
  qualification, Home) show the list as one drop-down line that stays at the
  top while scrolling.

## 6ai2. The learner life cycle: stages, activation and the tracker (5 December 2026)

Heidi's specification of 3 December 2026 (job sheet D99). The platform works
each of these out from its records; a person records only what it cannot know.

- **The cohort's stage** shows beside its name on every cohort page and in the
  tracker: Draft (no payment recorded), Setting up, Ready for induction,
  Active, Preparing for the EISA, Awaiting the EISA, Completed, Archived.
- **Activation** (Induction page, **Activate the cohort**). Until a cohort is
  activated its learners' material stays shut ("Opens when your cohort is
  activated"). The button is available once: the payment is recorded under
  Payments; every place booked is filled; for a qualification, every learner's
  LEISA is submitted to the QCTO (submitted is enough: the QCTO's 21 working
  days run from the induction); the calendar is planned; class sessions are on
  it. Each item not in place links to where it is done. Facilitation plans are
  shown as advice and do not hold activation up. Activating sends the welcome
  (with the link to set a password) to learners who have never signed in,
  tells the others the cohort is open, and emails everyone the induction's
  calendar invitation. A programme the QCTO is not told about has no QCTO
  item. Cohorts that had started, with learners on them, when activation was
  introduced count as activated on their start date.
- **Places booked** (Learners page): the number the client booked. Leave it
  empty for as many as are enrolled.
- **The client** is recorded with the payment, under Payments.
- **Each learner's six flags:** Enrolment (data missing, enrolled, submitted to
  the QCTO, registered with the QCTO); Induction (pending, attended, missed and
  rescheduled, missed); Progress (on track; behind schedule with one formative
  overdue or not yet competent; at risk with two or more); EISA entry (not
  eligible, eligible once every summative is competent, entry submitted, entry
  confirmed); Mock EISA (not attempted, needs remediation, ready); Outcome
  (pending, competent, not yet competent, left the programme).
- **EISA page:** the mock pass mark (50% unless changed) beside the EISA dates;
  **EISA entries**, where the ticked learners are marked as submitted to the
  quality partner, confirmed, or withdrawn; **Mock EISA and outcomes**, one row
  per learner. A mock score below the pass mark tells the cohort's facilitator
  (or, with none, the administrators) to schedule a revision session.
- **Cohorts list** (since 6 December 2026, D105; there is no separate Tracker
  page): four figures across the top (active cohorts, learners awaiting QCTO
  registration, EISAs within 90 days with entries not confirmed, learners at
  risk), then every cohort with its stage, client, enrolment against places
  booked, the next thing to do and how many items are overdue. A row edged
  amber has its EISA within 90 days and entries not confirmed; red has a
  session past its date with no register, or work past its due date not
  submitted.
- **A cohort is four tabs** (since 6 December 2026, following section 4.2 of
  the lifecycle specification), each holding the cohort's pages as sheets:
  - **Setup & enrolment:** Summary; Learners & LEISA.
  - **Rollout & facilitation plan:** Calendar; Class sessions; Induction &
    activation; Facilitation documents (the cohort file).
  - **Delivery & assessment:** Today; Assessment matrix & attendance.
  - **EISA readiness & closeout:** EISA; Monitoring visit; Archive.
- Above the tabs, one line says the **next thing to do**, with a button to it.
  When more than one thing is open before it, they are listed as **numbered
  steps in the order they are done**, each with a link to where it is done;
  step 1 has the button. The cohorts list shows step 1. Each tab shows how many of its points
  are done ("3/5"), a tick when all are, and a red mark when one is overdue.
  The points: payment received; learners enrolled; LEISA details complete and
  submitted (qualifications only); learning plan dated; sessions on the
  calendar; induction dated, cohort activated, induction held; learning
  delivered; EISA date set; entries confirmed; mock written; outcomes
  recorded; cohort file archived. A point is overdue once its date has passed,
  or when registers or work are late.
- **The Summary sheet** is one block of facts (client, payment, qualification,
  start, enrolled, registered with the QCTO, EISA date, work assessed
  competent), each open item with a link to where it is done, then every
  learner as a row with their six flags (downloadable as CSV).
- **The assessment matrix** has learners down the side and assessed work
  across, each cell coloured: grey not started, blue handed in, green
  competent, red not yet competent, amber absent.
- **What is missing says where to go** (D102, D103): each activation item not
  in place, each gap on Places booked, and each cohort with no induction under
  Enrolment notification has a link to the form that puts it right, already
  set to the right kind (for example "Add the induction" opens Class sessions
  with Induction chosen).
- **Reminders the platform sends by email:** at activation, the welcome and
  the induction invitation; 48 hours after a due date with nothing submitted,
  the learner and the facilitator; weekly from 90 days before the EISA while
  entries are unconfirmed, the administrators and SDFs (also a tile on Home).
  The platform does not send SMS.

## 6ai3. The monitoring-visit view (5 December 2026)

Job sheet D86. **A cohort's EISA readiness & closeout tab, Monitoring visit** answers the QCTO
monitoring tool's questions in its order, each from the platform's records,
with a link to the evidence: timetables and summatives planned; facilitation
plans; learning material; the LEISA within 21 working days; enrolment
documents; registers; the induction; workplace logbooks; who captures the
records; ongoing assessment; EISA readiness and invigilators; assessor reports
and feedback. Each answer is marked Answered, Gap (with the gap named) or
Check (nothing wrong found, but nothing to show either). For it to read well a
provider must: file facilitation plans against their lecture in the cohort
file; take a register at every session; record an invigilator other than the
cohort's facilitators on invigilated sittings; file assessor reports and
programme feedback in the cohort file.

Each gap has **Put it right →**, which opens the place it is fixed. A
sitting's invigilator can be named or changed after the sitting is set up:
on the session's page, under the supervised sitting, **Save invigilator**
(6 December 2026).

## 6ai4. Every gap says where it is fixed (6 December 2026)

Wherever the platform says something is missing, it links to the screen that
fixes it, and the link lands on the form. A provider needs nothing in place
for this; it is how to find things. The places that were added for it:

- **Provider details** in Settings: accreditation number, quality assurance
  partner, ward code and address. The statutory checks link here.
- **A question's marking guide**, on the paper's preview (Capture, open the
  paper): **Add the marking guide** under any question an assessor marks.
  Refused once anyone has handed the paper in, so the guide an assessor marked
  against is the one on record.
- **A module's assessment criteria**: from the qualification page, "Add its
  criteria" opens that module in the curriculum editor.
- **Viewing as a learner from a cohort** shows the learner's side even for
  someone who also holds a staff role; from People, a person is seen with all
  their roles.

## 6ai5. The LEISA file sent to the QCTO (8 December 2026)

The LEISA the platform produces (a submission's **Download the LEISA**) is the
file the QCTO's Learner Enrolments Guideline asks for:

- **An Excel workbook**, not a CSV, with one sheet named as the QCTO's
  template names it. Every cell is formatted as text, so a code such as `01`
  stays `01` when the file is opened and saved again.
- **Named `LEISAyyyymmdd-<provider>.xlsx`**, with the provider's **legal name
  exactly as it appears on its accreditation letter**. The platform takes the
  name from the provider's **registered legal name**, which the platform owner
  sets under **Clients** when the provider is added, so it must match the
  letter character for character. A provider whose legal name is recorded
  differently sends a file the QCTO may not match to its accreditation; ask
  the platform owner to correct it.
- **Dates as `yyyymmdd`**, phone numbers as digits only, POPIA agreement as
  `Yes` with its date, and the alternative ID type as the QCTO's code (527
  passport, 538 work permit, 565 refugee number, 533 where the national ID
  is used).
- The expected training completion date is required for every learner; the
  platform lists any learner without one before the file is sent.

**The second submission: readiness for the EISA (9 December 2026).** The
same file carries columns AK to AP, which the QCTO wants by the EISA
registration closing date. The platform fills them from its own records:

- **Statement of Results status and date** (AK, AL): `01` and the issue date
  once the learner's whole-qualification Statement of Results has been issued
  on the platform; `02` and no date until then. A statement for one study unit
  does not count. A statement dated after the cohort's EISA date is reported,
  because the QCTO refuses it.
- **Assessment centre code** (AM): set once per cohort, on the cohort's
  **EISA** page, as the accreditation number of the centre where its learners
  sit the EISA. Required once a statement is issued.
- **Readiness type** (AN): `1` (enrolled) until the statement is issued. Then
  `4` for training and assessment by the provider, or `5` where the cohort's
  EISA page says the learners were prepared by e-learning. A learner whose RPL
  application was granted is `2`; partly granted, `3`.
- **FLC and its number** (AO, AP): the learner chooses the FLC from the QCTO's
  eight codes on the enrolment form, with the number it rests on (an FLC
  statement number, or a Grade 12, NCV or N3 certificate number). Recognised
  through RPL: `RPL` and the date of the assessment, as `RPL20260315`. For a
  qualification at NQF 5 or above the platform writes `06` (not applicable)
  itself. Missing FLC details are reported only once the statement is issued.
- Where a learner's statement was issued before the platform held it, the
  values from an imported LEISA are used instead.

## 6ai7. A programme's registration with the QCTO and the QCTO's circulars (9 December 2026)

The QCTO registers each qualification and skills programme for a set period.
These dates belong to the programme's registration with the QCTO, not to the
provider's own intake. The OQSF Policy (2021, section 23) sets out what they
mean:

- **Registration end:** the programme's registration with the QCTO ends.
  First-time learners may still be enrolled after it, until the last date for
  enrolment. The platform warns; it does not refuse.
- **Last date for enrolment:** no first-time learner may be enrolled after it.
  The platform refuses a new cohort starting after it, as well as a learner
  joining a cohort after it. Learners already on the cohort keep their place;
  a study unit made live later still reaches them.
- **Last date for achievement:** everyone enrolled must achieve the programme
  by then. A planned or running cohort ending after it is reported on the
  programme's page, with a link to its calendar.

The dates show on the programme's page under **The programme's registration
with the QCTO**, for whoever manages programmes.

**The QCTO's circulars.** The QCTO moves these dates by circular. The platform
reads every current circular on the Library's Regulator shelf and, on each
programme it names (by SAQA ID, or SP number for a skills programme), shows
what it changes beside what is recorded, with **Apply these dates**. Applying
it records who applied which circular in the audit trail. A circular that
deregisters a programme is shown with its reason and has nothing to apply.

What a provider must have in place: each programme's **SAQA ID or SP number
recorded exactly** as the QCTO writes it (`118709`, `SP-220320`), because that
is how a circular is matched to it. The platform owner keeps the circulars on
the Regulator shelf current; a new circular is read as soon as it is loaded.

## 6ai8. The final assessment's people and papers (9 December 2026)

Three rules from the Assessment Policy are held on every supervised sitting
(the session's page, under **Supervised sitting**):

- **Who may invigilate (6.2.9).** Nobody involved in the learners' training
  may invigilate their final assessment. The platform refuses the cohort's
  facilitator as well as anyone who facilitated one of its sessions; neither
  appears in the invigilator list. A provider therefore needs **at least one
  person who did not train the cohort** to invigilate it.
- **Identity (6.3.7).** The register has an **Identity** column: press **ID
  checked** once you have checked the candidate's identity document (and, at
  an external assessment, their Statement of Results). It can be pressed
  before admission. The header counts how many have been checked.
- **Printed papers (6.2.11).** Printed question papers are collected and
  destroyed within 24 hours of the sitting. Once the sitting is closed, record
  **Papers destroyed** or **No papers were printed**. After 24 hours with
  nothing recorded, the sitting page shows it in red and the monitoring visit
  lists it as a gap. A record made late is marked as late.

## 6ai9. Signatures and releasing a Statement of Results (9 December 2026)

**Your signature.** Each member of staff who signs documents keeps their own
signature on the platform: under your name in the menu, **Your signature**.
Upload a PNG or JPEG (up to 1 MB; dark ink on a white or clear background)
and give your designation as it should be printed ("Academic Manager"). Use a
signature made for the platform rather than your everyday one. Only you can
set it; it is used only on documents you sign; each use is recorded.

**Releasing a statement.** A Statement of Results is not released when it is
issued. It waits, unseen by the learner and not verifiable, until somebody
who may issue statements:

1. opens it from **Statements to release** (or from the learner's readiness
   page, where it is marked "Awaiting check and signature");
2. checks the learner's name and ID number against the records and the
   identity document, then ticks to say so;
3. presses **Sign and release**.

The platform compares the name and ID number on the statement with the
learner's record and refuses if they differ. Correct the record, withdraw the
statement and issue it again. Your signature, name and designation are
printed in the statement's confirmation block. A provider using its own
statement template can place `{{ signatory.name }}` and
`{{ signatory.designation }}`; the signature image is printed below it.

What a provider must have in place:

- **at least one person with a signature on the platform** who may issue
  statements;
- **an ID number on every learner's record**.

Without either, no statement can be released.

## 6ai10. The candidate number (9 December 2026)

When the assessment quality partner accepts a learner's EISA entry it gives
them a candidate registration number. Record it on the cohort's EISA page,
in the learner's row (**Candidate no.**), once the learner is entered. The
learner sees it on their calendar beside the EISA date.

## 6ai21. A cohort's evidentiary checklist and its contact (15 December 2026)

The employer's representative or project manager provides the cohort's
documents for the B-BBEE scorecard and the SARS learnership audit on the
platform, through a link, and sees nothing else (job sheet D130).

**What the provider must have in place**

- **Its checklist as a Word document (.docx).** Each document is one row of
  a table whose first column is headed **Evidentiary Documentation**; the
  second column holds its purpose. A row with only a heading of the form
  `A. Core Enrolment ...` (a capital letter, a full stop, a space) starts a
  section. Other tables in the document (the cohort header, signatures, a
  reference key) are ignored.
- **Wording the platform reads.** "per Learner" in a document's name makes it
  one per learner. "Learnership" anywhere in its section, name or purpose
  makes it for a learnership only. Section E, a certificate or statement of
  achievement makes it due at completion; payslips, payroll, attendance,
  logbooks and progress reports make it kept up to date while the programme
  runs. Names beginning "SDP" or "LEISA", the provider's own name, "Attendance
  Records" alone and "EISA Attendance Register" are the provider's own
  documents. Each guess can be corrected before the checklist is confirmed.
- **One confirmation.** Under **Management, Evidentiary checklists**, read the
  document, check each line and choose **Confirm this checklist**. Once it is
  used on a cohort its lines are fixed; read the document again as a new
  checklist to change them.

**On each cohort**

- On the cohort's **Checklist** sheet (Setup and enrolment tab), choose the
  checklist and give the contact's email address. They receive a link that
  works for 30 days; a fresh one goes each week until they open it.
- On first opening it they give their name, ID or passport number, cell
  number, designation, company and capacity (employer or project manager),
  and choose a password. They are added under **People** with the role
  **Cohort contact**, and can open only the checklist, their messages and
  their own account.
- They answer the employer and programme questions at the top. Saying the
  programme is not a learnership takes the learnership-only documents off.
- Above the list (since 17 December 2026, D137) the contact sees **Your
  checklist, step by step**: five numbered stages (the employer's details,
  before the start, while it runs, at completion, the provider's final check)
  with the mascot naming the one thing to do now and a button that goes to
  that document's line. A document returned with a note always comes first.
  Documents due while the cohort runs count as due from its start date, and
  those due at completion once the cohort is marked finished, so keep the
  cohort's dates and status current. **For providers:** set who provides each
  document and when it is due on the checklist template; the stages are built
  from those two settings.
- Each upload is filed in the cohort's file, in the folder **Evidentiary
  Documents**, so it is in the cohort's zip and its archive.
- Staff accept a document, return it with a note (the contact is emailed at
  once) or mark it not applicable, then **Finalise the checklist**.

**Reminders** (sent with the daily notification run)

- Documents due at the start: weekly while any is outstanding or returned.
- Documents kept up to date: monthly while the cohort is running.
- Documents due at completion: weekly once the cohort is finished.
- Nothing after the checklist is finalised.

**Removal.** When the cohort's archive is verified or the cohort is
cancelled, the contact's link is closed and their role ended. If they hold no
other role and are not the contact on another live cohort, their name, address,
ID number and password are cleared and their sittings ended. The documents
stay with the cohort.

## 6ai20. Answers settled on 11 December 2026

- **The provider's telephone number** goes under **Settings, Provider
  details**. The skills programme form's contact line is filled from it; until
  it is there, the form lists it among what is missing.
- **Who carries out an RPL** is chosen when the application is opened: the
  provider, or the assessment partner. The LEISA's readiness column gives
  code 2 for the first and 6 for the second, so choose correctly at the start.
- **A fault the user cannot put right** (the database not answering, storage
  full, a missing file) now says so on screen with a reference such as
  `F-7K2Q9D`. The user gives the reference to IT support; IT support finds it
  in the server log (`docker compose logs app`, search for the reference),
  beside the cause. A page that fails to show gives a reference the same way.
  A provider must have someone named for IT support who can read that log.
- **Internal summatives** interrupted by a fault keep the one additional date;
  the QCTO's 80/20 rule applies to the EISA only.

## 6ai19. Online assessment: practice first and a portfolio that moves (9 December 2026)

Two of the QCTO's e-assessment principles shape how online papers work:

- **A practice paper before the summative** (principle 9). Where a course has
  a published formative paper, a learner's first summative attempt in that
  course waits until they have handed one in. Give every course that ends in
  an online summative a short practice paper with the same kinds of question.
  A course without one is not held.
- **A portfolio the learner can take elsewhere** (principle 8.5). On a cohort's
  **Archive** page, each learner not yet archived has **Portfolio to take to
  another provider**: a zip of their evidence, decisions, statements and
  certificates for the cohort's qualification, with a page that opens in any
  browser and a manifest.json another system can read. Nothing is removed or
  marked archived. Each download is recorded in the audit trail.

The platform keeps answers as they are given and runs the clock on the server,
so a dropped connection loses nothing already saved.

## 6ai18. Recognition of prior learning, step by step (9 December 2026)

**Prior learning** lists every application in progress with its next step, in
the order the QCTO's RPL Policy (2022) sets:

1. **The diagnostic assessment** (6.7.1). Record the date, whether the
   candidate is approved for RPL and what the diagnostic showed. A candidate
   not approved is closed as refused, with that reason; tell them why.
2. **The advisory session.** Record what the candidate was told to gather. It
   cannot be recorded before an approved diagnostic.
3. **A judgement per module,** by an assessor. Each counts once a moderator
   who did not make it confirms it.
4. **An appeal** (6.4.7), if the candidate disputes a judgement. Record the
   date and the grounds. Somebody who did not judge the candidate records the
   decision; the platform refuses the assessor who judged.

A provider needs a diagnostic instrument for each qualification it offers RPL
against; the platform records the result, not the instrument.

## 6ai17. A skills programme's enrolment form (9 December 2026)

For learners enrolled on a skills programme, **Enrolment notification** gives
the QCTO's own Skills Programme Enrolment Form instead of the LEISA, in two
stages:

- **Stage 1: enrolment.** The Implementation Plan and the learners' data. Send
  it within 5 days of enrolment to splearnerenrolments@qcto.org.za.
- **Stage 2: FISA results.** The same form with each learner's FISA date and
  result. Send it to assessments@qcto.org.za within 21 working days of the
  FISA.

The Head of Institution checks and confirms each stage before it goes. The
contact person on the plan is whoever downloads it; their telephone number is
not held, so add it before sending. The plan's RPL count comes from learners
enrolled through the RPL route. Two mappings wait for Heidi to confirm: the
two postal-code columns (postal address and home address) and Employment
Status, which is filled from the LEISA's socio-economic status.

## 6ai16. Preparing for a QCTO monitoring visit (9 December 2026)

The cohort's **Monitoring visit** page asks the QCTO instrument's questions in
its order and answers each from the records. For it to answer fully, the
provider must have in place:

- the programme's accreditation number, letter date and period (on the
  programme's page, under the accreditation details);
- support needs recorded for learners with special needs, and each learner's
  citizen status on the enrolment form (foreign learners are those recorded as
  "Other"; file their passport, study permit and SAQA evaluation with their
  enrolment documents);
- each workplace learner's agreement with a named mentor, and the signed
  agreement filed as the learner's "Workplace agreement" document;
- minutes of management and staff meetings, filed in the cohort file as
  **Minutes of a management or staff meeting**.

After each visit, record it under **Monitoring visits**: the date, the
monitor, the ratings and the recommendations. Record what was done about the
recommendations once it is done; until then the page shows it as a gap, and
the next monitor will ask.

## 6ai15. Choosing each cohort's EISA sitting (9 December 2026)

Enter the partner's sittings for the year on **External assessment** as soon
as the partner publishes them (usually December). Give each cohort an expected
end date (on creating it, or later under **Start and expected end** on its
plan). The platform then names the first sitting after each cohort's end whose
registration is still open; **Use this sitting** on the cohort's EISA page
sets its dates, and the 90-day EISA step runs from them.

## 6ai14. The accreditation period per programme (9 December 2026)

Each programme's page has **Your accreditation for this programme**. Enter
the accreditation number, the date of the letter and the period from the
accreditation letter. One letter often covers several programmes; enter it on
each. The platform warns six months before the period ends and names any
cohort running outside it. The QCTO accepts learner data only within the
period, so the LEISA lists any learner it would reject.

## 6ai13. EISA results from the partner's spreadsheet (9 December 2026)

Upload the assessment partner's results on the cohort's external assessment
page. The spreadsheet must be XLSX or CSV (save an older .xls as XLSX first).
It needs a heading row with a result column (headed Result, Outcome or
similar) and a column that identifies the learner: identity number,
candidate number or name. A date column is used when present. Results are
read as Competent (or C, Pass) and Not Yet Competent (or NYC, Fail); anything
else is shown and left out.

## 6ai11. Handing over the QCTO certificate (9 December 2026)

When a qualification certificate reaches the learner, open the learner's
EISA readiness page and choose **Record the handover** under the
certificate, with the date. For a skills programme the provider collects the
certificates from the QCTO and distributes them (Certification Policy 7.5).
A certificate may not be withheld for fees owed (7.6); the platform never
links the two.

## 6ai12. The STATSSA area code (9 December 2026)

The enrolment form offers STATSSA's own list. The learner types the place
where they live and picks it from the list; the code fills in. The search
covers every province: the province on the form is the province of work, and
a learner may live in another (11 December 2026). The list ships with the platform. When STATSSA publishes a new one,
rebuild it with `scripts/build-statssa-areas.py` and the new spreadsheet.

## 6ai6. The Library and its shelves (8 December 2026)

**Library** (in the Learning menu) holds every document in one place, on
shelves:

| Shelf | What goes on it | Who sees it |
|---|---|---|
| Learner shelf | Documents filed as "Learner shelf": handbooks, learner guides, anything learners may open | Staff and learners |
| Regulator documents | The QCTO's own policies, guidelines, templates, forms and circulars | Staff of every provider |
| Policies and procedures, Accreditation, Contracts, Statutory, Operational, Other | The provider's own documents, by the category chosen when filing | Staff who hold the records permission |

- **Search** looks inside PDFs, Word documents, PowerPoint decks and text
  files, as well as at titles, and quotes the passage it found. A scanned PDF
  has pictures of words, not words, so it is found by its title only: file a
  text PDF where one exists. On the Regulator documents shelf a scan uploaded
  with the AI extension on is transcribed and can be searched. The provider's
  own records are never sent to the extension.
- A learner sees the Learner shelf and nothing else; a search never finds a
  document a person may not open.
- A PDF or Word document opens as its pages on screen; a picture shows as it
  is; anything else downloads. **Download** is beside every document.
- To put a document in front of learners, file it under **Learner shelf**.
  A statutory document marked for learners also reaches them, and staff see it
  marked "on the Learner shelf too".
- Retention, expiring documents and the disposal register are on **Records &
  retention**, for staff.

**Regulator documents** is one shelf for every provider on the platform,
kept by the platform owner; a provider does not load or maintain it. Each
document carries a line saying what in the platform it governs. These are
genuine QCTO documents shown as what they are; nothing the platform itself
produces carries a QCTO or SAQA logo.

For the platform owner: documents filed before the search existed (8 December
2026) are read once with `npx tsx scripts/index-library-text.mts`; `--all`
reads every document again.

For the platform owner: add regulator documents on the Library page, several at once. A
file the platform knows (the QCTO's published file names) is described
automatically; any other is titled from its file name and listed for
checking. A file already held is recognised and not added twice. To replace
an edition, add the new file alone and choose the edition it replaces; the
old one is kept under **Superseded editions**. A whole folder can also be
loaded on the server with `npx tsx scripts/load-regulator-library.mts
<folder>`.

## 6ai14. The programme studio (15 December 2026)

The studio (**Programme studio** in the menu, `/studio`) builds a whole
learning programme from the regulator's documents. It is granted to one
person at a time, on the server, and nobody else sees it in the menu, in the
menu editor or at its address:

```
npx tsx scripts/studio-access.mts someone@example.org --on
npx tsx scripts/studio-access.mts --list
```

The person also needs a role that may build qualifications. Everyone granted
the studio in one organisation sees the same programmes, so grant it to the
instructional designer who builds and to the subject-matter expert who signs
off. Building uses the builder's own AI extension (Claude or Gemini), switched
on for the sitting; approving the study units needs no AI, and the screen
records who approved them.

What the provider supplies:

- **The regulator's documents:** the qualification document, the curriculum
  document and the assessment specification (EISA), as published. Nothing
  else. A study unit plan, a schedule or a template is not needed.
- **A file name prefix** (Curiosa's is `CF`), the cohort name, the induction
  date, the first lecture, the lecture day and how many lectures a month, the
  lecture and summative times, the days allowed for marking and internal
  moderation and the number of EISA preparation lectures.
- **The provider's look** is taken from **Settings**: the display name,
  colours, typeface and logo. Set them before building.

What it builds, named by the provider's convention
(`CF 118706 SU1 WB1`, `CF 118706 SU1 WB1 AG`, `CF 118706 SU1 SA1 V1`,
`CF 118706 SU1 SA1 V1 AG`, `CF 118706 Handbook`, `CF 118706 Rollout
Schedule`, `CF 118706 Study Unit Alignment`, `CF 118706 Learning Programme
Matrix`):

- one study unit per exit level outcome, with every module the primary
  module of exactly one study unit, which you approve before anything else;
- a knowledge module gets one workbook per five topics; a practical module
  gets one per practical skill, three at most; a work experience module gets
  none;
- one summative per study unit in two versions, three hours, 100 marks,
  pass at 75%, each with an assessor guide that names the criteria assessed;
- the roll-out schedule, as Word and as Excel (the Excel is the one the LMS
  reads), with results released only after the marking and moderation days;
- workbooks carry no marks, and every element and internal assessment
  criterion of their topics is practised. Anything a workbook still leaves
  out after it is written is added to it, not reported;
- the handbook in the order the programme is taught: a study unit at a time,
  with **Now complete Workbook n** after the topics that workbook practises.
  Each workbook names the handbook sections to read first. Every element a
  workbook practises is taught in the handbook (16 December 2026);
- a facilitation plan for every lecture (`CF 118706 SU1 FP3`), on the
  provider's template: programme, modules, agenda, time, resources and
  proceedings filled in, with the lecture plan as the annexure (timed
  segments, a question and answer for each, the handbook sections to read).
  Facilitator, delivery mode, apologies and attendance are left for the
  session: QCTO monitoring visits ask for these plans with the attendance
  registers. Each lecture teaches the topics of the workbook handed out that
  evening; a study unit's last lectures consolidate it before its summative;
- handouts for each study unit (`CF 118706 SU1 HO1`): three to five job aids
  drawn from the handbook (checklists, templates, procedures, legislation
  summaries) and a reading list. **Every reading-list entry is checked before
  it is kept:** a link must open and the page must be about the entry; a book
  must be found by title and author in Open Library, the Internet Archive's
  free catalogue, whose details then replace the model's. Anything that fails
  is removed and listed in the development notes;
- the Mock EISA and its assessor guide (`CF 118706 Mock EISA`), across every
  study unit, using the pass mark and duration the assessment specification
  states. The convention writes `CF Mock EISA`; the programme number is added
  so two programmes' papers never share a name. The folder import asks which
  study unit to attach it to, since the LMS has no place yet for a paper that
  belongs to the whole qualification;
- the studio says what to do next (16 December 2026, the pattern of the
  cohort pages): on its front page the mascot names the next step of the
  programme being worked on, with a button to it, and every programme has
  its own button; on a programme, six numbered steps (the regulator's
  documents, the study units proposed, approved, the programme built, its
  documents checked and approved, then transferred to the LMS), the current
  one explained with a button straight to it. A set that was built before its
  study units were approved still asks for the approval first;
- the roll-out schedule has one **Assessment feedback** column, for workbooks
  and summatives alike (meeting of 15 December 2026); results follow 21 days
  of moderation by default.

Any document can be written again with your instruction until the programme
is approved for the LMS. One corrected by hand is not written again (the
build keeps corrections); the Studio says so, and it is corrected by hand.

**Reading, marking and correcting by hand (17 December 2026).**

- **The filing system.** A programme's documents are filed by what they are,
  never by where they were put: **Programme documents** (alignment, matrix,
  roll-out schedule, handbook, Mock EISA), then each **Study Unit** with its
  **Workbooks** (each with its assessor guide), **Summative assessments**
  (each version with its guide), **Handouts**, **Facilitation plans** and
  **Other documents**, then the **Regulator documents**. The folders come
  from the file names, so a provider's files must keep the naming
  convention: `SU<n>` for the study unit, `WB<n>`, `SA<n> V<n>`, `HO<n>`,
  `FP<n>`, and `AG` at the end of an assessor guide. A file without them
  goes to Programme documents or Other documents.
- **Module chips.** On **1. Study units**, each module's chip opens it: its
  topics and weights, and every document built for it (its workbooks and
  guides, the study unit's summatives, the handbook for a knowledge module,
  the matrix). Each opens in the reader.
- **The reader** uses the whole width of the screen, so a page reads at 100%
  to 120%. The folders are on the left, opened at the document you are on.
- **Mark for editing.** Tick it on any document while you read. The marked
  ones gather under **To edit** at the top left, with a dot in the folders.
- **The holding folder.** In Edge or Chrome, **1. Save to holding folder**
  writes the marked documents into a folder on your computer that you choose
  the first time (remembered on that computer), inside a folder named after
  the programme and in the same subfolders as on screen. Open them there in
  Word, Excel or LibreOffice and save your changes under the **same name**.
  **2. Take back the edited** reads them from the same places. In another
  browser: **Download the marked (zip)**, unzip it, edit, then choose the
  edited files to take back.
- **What happens to a file taken back:** one that changed replaces the
  document and loses its mark; one that did not change keeps its mark, so it
  stays on the list; a file of another type (a PDF for a Word document) is
  refused. The copy it replaced is kept in storage. A document corrected by
  hand shows **edited**, and building the programme again keeps your copy
  rather than write the model's draft over it.
- **Once approved for the LMS** (20 December 2026) the documents are no
  longer marked, taken back or written again in the studio, and the
  programme is not built or proposed again, so the LMS uploads exactly the
  programme that was signed off. To change anything, recall it. Once the
  upload has created the qualification its documents are the LMS's: the
  studio says so and links to them, so there is only ever one copy to
  correct.

**Programme files on a qualification (17 December 2026, every provider).**
On a qualification's page, **Documents**, the **Programme files** button opens
the same view for any programme in the LMS, built in the studio or not: its
current documents in folders, read across the screen, with **Mark for
editing** and the holding folder exactly as above. A file taken back comes in
as a **corrected version** of its document (as **Upload a corrected version**
does), so the earlier one stays in the record; select **Build again** on
**Check and make live** for the programme to read it. The folders come first
from what the LMS knows about each document (the study unit it is filed
under, and its kind: workbook, memorandum, summative, facilitation plan),
then from its name, so a provider's own naming works as long as each
document was filed against its study unit when it was loaded. Who may use
it: whoever may manage qualifications.

**Moderation reports (17 December 2026, every provider).** A moderator's
report on a programme (an internal fit-for-purpose report, or an external
moderator's) is uploaded on the qualification's page, **Documents**, as the
kind **Moderation report**. It is filed in the **Moderation** folder of
Programme files, after the regulator's documents. Learners never see it; it is
held back from them as marking memoranda are. A file whose name contains
"moderation report", "moderator's report" or "fit for purpose" is recognised as
one when a folder is uploaded. To send a programme to an external moderator,
mark its documents and use **Download all (zip)** in Programme files.

**The quality check and approval (20 December 2026).** Roland: "there is
supposed to be an approval step between Programme Built and Transfer to the
LMS. The transfer is not an automatic step. A quality checker (in this case
Heidi) must check the content." A finished build waits at step 5, **Check the
documents and approve them**. The quality checker reads every document in
the reader with **Next**, ticks **Mark for editing** on any that needs
correcting by hand and brings it back corrected through the holding folder,
or has one written again with an instruction under **3. The documents**.
Then **Approve the programme for the LMS** (under **4.**, or from **Quality
check** beside any document in the reader); it asks once. The approval is
refused while the build has pieces still to write or a document is still
marked for editing, and the page says which. It records who approved it and
when, in the programme's page, the studio's list and the audit trail. Only
then is the programme transferred to the LMS. A programme whose study units
changed after a build shows **Built in part** and asks for **Continue where it
stopped** before the check.

**From the studio to the LMS (17 December 2026; ROFT's own studio only).** A
programme approved for the LMS in the studio waits under **Qualifications**,
**New qualification**, at the top, as "waiting to be uploaded". **Start the
upload** hands it to the folder import with the regulator's documents first;
you check what was read and the qualification is created in draft. An upload
started and not finished shows **Continue the upload**.

**Transferred and recalled (17 and 20 December 2026).** Once approved for the
LMS, the studio shows the programme as **transferred to the LMS**. Until the
upload has created the qualification, **Recall from the LMS** takes it back.
It asks once, then withdraws both approvals, takes the programme off New
qualification and discards an upload already started; the steps return to
approving the study units and building the programme again. Whenever study
units are approved with changes (after a recall or after proposing them
again), everything arranged by study unit is written afresh at the build:
the workbooks, summative assessments, handbook front, facilitation plans,
handouts, reading lists, FISA and Mock EISA. The handbook's parts are written
by curriculum topic and are kept, as is any document corrected by hand. If
the study units come back unchanged, everything written is kept. A recall is not
offered while the LMS is still reading the upload, nor once the qualification
exists. Each recall is recorded in the audit trail.

**The menu from anywhere (17 December 2026, every provider).** **Ctrl+M**
opens the whole menu as a panel on the right, on any page, at any screen width
and however far down the page. On a narrow screen, or a laptop zoomed in, the
menu bar folds into one **Menu** button; Ctrl+M opens the same panel.

**The facilitator's Home (17 December 2026, every provider).** The
introduction lists the facilitator's work in lecture order, numbered: prepare
the facilitation plan, hold the session, mark the register, write the
proceedings, give assessment feedback; for a combined Facilitator / Assessor,
assess and follow up learners held for review follow on as 6 and 7. Each goes
straight to that step of the lecture in hand. The cohort cards below show only
the cohorts the facilitator is assigned to: named as the cohort's facilitator,
taking one of its sessions, or named on its programme where the cohort names no
facilitator of its own. A facilitator assigned to none is told so on Home.

**Fonts in uploaded documents (18 December 2026, providers with their own
typeface).** A provider that sets its own typeface under **Settings, Branding**
gets its Word and PowerPoint files in that typeface's faces as they are
uploaded, through Programme files or a folder upload (including the studio's
hand-over). Every serif font a file names (Times New Roman, Cambria, Georgia and
the like) becomes the text face; a serif heading font in the file's theme
becomes the heading face. For the Montserrat and Open Sans typeface these are
Open Sans and Montserrat. Sans-serif fonts such as Calibri or Arial are kept as
the author set them; symbol and monospaced fonts are never changed; text,
layout, colours and pictures are untouched. A provider without its own
typeface gets its files exactly as uploaded. Learners' evidence is never
changed. What a provider needs: anyone opening a downloaded file in Word should
have the typeface's fonts installed (Open Sans and Montserrat are free from
Google Fonts), or Word substitutes its own.

**The Learning Material style (22 December 2026, providers with their own
typeface).** Every document such a provider's programmes carry looks like one
example (for Curiosa, Heidi's example workbook): the provider's crest in the
first page's top right corner; on every other page the logo on the left of the
header and the document's line on the right; a thin accent-coloured line under
the header and over the footer, with an empty line between them and the text;
"© year" and the provider's name on the left of the footer and "Page n of m" on
the right; A4 with 2 cm margins; space after every paragraph; no single line
left alone at the top or foot of a page.

- **What the studio writes** is made this way, with each activity on a new
  page, a question kept on one page with its options and the declaration's
  three lines (name, signature, date).
- **What is uploaded** (Programme files, a folder upload, the studio's
  hand-over) is given the same header, footer, crest, page and spacing as it
  arrives. Its words, its own headings, colours and tables are left as the
  author made them. A header the author wrote keeps its words as the header's
  line; where there was none, the line is the file's name. A file is put into
  the style once; uploading it again changes nothing.
- **Pages printed from a screen** (a session's facilitation plan, an assessor
  report, a moderation pack, a FISA confidentiality agreement, class notes)
  print with the same footer and header line and the crest on the first page.
  The logo is left off the header of a printed screen: browsers print a
  picture in the margin badly.
- **The name on these documents** is the provider's owner name (Curiosa
  Foundation NPC). Certificates, Statements of Results, EISA registrations and
  the enrolment form keep the legal name.
- **What a provider needs:** its crest as a square PNG and its logo, both with a
  transparent background. A provider without its own typeface gets its files
  exactly as uploaded.

**Fonts in the document reader (18 December 2026, every provider).** A Word
file is drawn with the fonts it names. Where a device lacks one, the reader
uses a face this site serves (Carlito for Calibri, which has the same letter
widths; Open Sans; Montserrat) and then the font's own family, so a sans-serif
document never falls back to the browser's serif.

**Layout of programme documents (18 December 2026).** Two rules hold for every
document a provider uploads, and the studio writes its own documents to them:
nothing floats (headings are paragraphs, never text boxes or frames; the logo
and pictures sit in line with text; tables are never positioned), and table
cells have margins of 0.20 cm on all four sides, set as the document's default.
A floating heading is not read as a heading and shows out of place in the
reader. For Curiosa the full rules (A4, 2.0 cm margins, colours, fonts,
numbering, tables, header and footer, file names, and the look of the
screens) are in **Curious Clara**, the style guide Heidi refers to by that
name: `Design/Curious Clara - Style Guide.docx`, built by
`scripts/curious-clara.mts` with the studio's own writer. It guides Curious
Callum, Curiosa's name for the LMS and the Studio. Another provider would set
its own.

**Making a provider's documents to its style (18 December 2026).** Roland:
every Curiosa document is made to one standard from now on, the way the Studio
makes programme documents. `scripts/curiosa-doc.mts` turns a plain marked-up
text into a Word file with the Studio's own writer, in the Curiosa Foundation
look; the `curiosa-documents` skill (`.claude/skills/curiosa-documents/`)
describes how. For a provider's older documents, `scripts/document-fonts.mts`
can also move one named font to the provider's face (`--provider`, `--also`)
while leaving the files a named person created (`--keep-creator`, read from
the file's own properties). Curiosa's documents moved from Calibri to Open Sans
this way, except those Heidi created, which keep her Calibri. Uploads still
change serif fonts only.

**Three kinds of programme (D144, 18 December 2026).** The studio builds a
full qualification, a part qualification and a skills programme, each from the
regulator's own documents, and tells them apart by reading them:

- *A full qualification:* the qualification document, the curriculum and the
  assessment specification (EISA). Every module in the curriculum is built.
  The programme ends with a Mock EISA.
- *A part qualification:* its own qualification document, the curriculum of the
  whole qualification and the assessment specification. Only the modules the
  part's own document lists are built (118710 takes 9 of the curriculum's 22);
  the development notes name those left out.
  *Without its own document (D165, 24 December 2026):* upload the whole
  qualification's three documents. Where they set out part qualifications, the
  Studio asks which programme to build before it proposes any study units: the
  whole qualification or one of the parts. For a part, type its own SAQA ID,
  which those documents do not print, and correct its title if it is registered
  differently. The choice cannot be changed once study units are proposed;
  start a new programme for another part. Upload the part's own SAQA document
  when you have it: only that document gives its entry requirements,
  recognition of prior learning and articulation. On transfer the LMS files the
  part under its whole qualification; if the platform does not hold the whole
  qualification yet, it is added first, in draft, from the same documents.
- *A skills programme:* its Skills Programme Document and its curriculum, two
  documents. There is no EISA. The programme ends in a **FISA** (final
  integrated supervised assessment) that the provider sets, conducts and
  moderates. The FISA's time, total marks and pass mark come from the "Format of
  FISA" section of the Skills Programme Document; where it asks for a practical
  as well as a written assessment, both are built. Where the document is silent
  the studio uses 3 hours, 100 marks and 60% and says so in the development
  notes. The summatives of a skills programme pass at the FISA's pass mark.

The FISA follows Heidi's examples (the Skills Development Facilitation
Practitioner FISA, December 2026): a cover with the programme's facts, the
candidate's details ending in Competent / Not Yet Competent, a score grid for
the assessor and the moderator, the general FISA rules and the candidate's
declaration; then one scenario for every section, each question part naming the
criterion it tests. Part 2, the practical, has a brief, tasks with deliverables,
an appendix of material to analyse, at least five probing questions (why, what
if, when or result, how, embedded knowledge), the C / NYC rubric, compulsory
sections marked * and the final decision with signatures. Version 2 of each part
is the alternative instrument for re-assessment. The assessor guide's table is
Question, Answer, Mark Allocation, Criteria Met. The look is the provider's own.

File names: `{prefix} {SP number} FISA V{1|2} Part {1|2}`, with ` AG` for the
assessor guide, e.g. `CF SP-220320 FISA V1 Part 1 AG.docx`. The LMS files a
FISA's AG as an assessor guide, kept from learners, and shows the FISA with the
programme documents. Documents of a skills programme name it by its SP number,
never "SAQA ID".

**Guidance for a programme (19 December 2026).** Roland: the Studio needs to be
told how to approach a programme and which standards its handbook draws on,
the way `Programme Development - Studio/Programme Development in Order of
Priority.docx` lists them per programme ("Standards for Handbook": MASA for
118706, Coetzee et al for the learning and development programmes, SABPP for
HR). **Guidance for this programme** on the Start a programme form takes up to
6 000 characters; every request the Studio makes while building carries it, so
the study units, handbook, workbooks and assessments all follow it. The
regulator's documents still decide codes, criteria, credits and marks. It can
be changed on the programme's page until the programme is transferred to the
LMS; documents written after the change follow it, those already written stay
until they are written again. The form no longer asks for a cohort name:
cohorts are made in the LMS, against a programme that already exists. Nor
does it ask for an induction date: the roll-out schedule the Studio writes is a
**template** for the programme, an aid to making cohorts later, so its dates
are an example worked from a planned first lecture (the induction a week
before). Each cohort's own schedule, with its dates and people, is made in the
LMS. While the Studio works, its page shows a turning circle, the time elapsed
and what it is doing, and updates itself every 5 seconds; proposing study units
usually takes 3 to 10 minutes. If the server restarts in the middle, the
Studio carries on by itself within a few minutes.

**The Studio checks itself (19 December 2026).** Before it writes anything on
Build or Continue, and whenever **Check the programme** is pressed, the Studio
checks the programme without asking the AI, so the check costs nothing. It
reads each module's credits and NQF level again from the curriculum it holds
and corrects what the document settles, listing what it changed. It reports,
without stopping, credits that do not add up to the stated total and modules
whose credits could not be read. It stops before writing while a module is the
primary module of no study unit. It lists what is written and what is still
to write, by kind, and the pieces kept with problems the AI could not put
right, which can be written again with an instruction once the build ends. A
curriculum's module credits are read from the module headings or from its
curriculum structure table ("Number Title NQF Level Credits", a row per
module ending in its level and credits).

**Internal assessment criteria the curriculum does not code (22 December
2026).** The QCTO usually codes its criteria (`IAC0101`). Older curricula do
not: 97154 numbers them 1, 2, 3 under each topic, 91671 and 118774 only bullet
them. The platform reads all three, under a heading of "Internal Assessment
Criteria", "Associated Internal Assessment Criteria" or "Assessment Criteria",
and gives an uncoded criterion the code the QCTO would: `IAC`, the topic's
number, its place in the list (the second under KM-01-KT03 is `IAC0302`). A
curriculum code printed as nine digits (`242402000`) is read as well. The
Studio **stops before writing** when a third or more of the knowledge and
practical topics have no criteria, because the workbooks and assessments are
written against them; report it to platform support with the document. Fewer
than that is a warning naming the topics: some published curricula leave the
criteria out of a topic. When criteria are found for a programme already
written, the check measures what is written against them, keeps every piece
that covers them and sets only the others aside for **Continue where it
stopped** to write again. Documents corrected by hand are never replaced, so
correct those by hand.

**Continue, and what the AI subscription pays for (20 December 2026).** When a
build stops part-way (a usage limit, a restart, the extension switched off),
the button reads **Continue where it stopped**: only what is still missing is
written and nothing already written is paid for again. With Claude, each
request carries only the Studio's own instructions. The person's own model
(Opus) writes everything that decides how the outcomes are covered: the study
units, the handbook, workbooks, summative assessments, FISA and the Mock EISA.
Sonnet writes the facilitation plans, handouts and reading lists, which only
rearrange handbook text already written; the Studio links each lecture and
handout to its topics itself and checks the result. A provider that uses
Claude for the Studio needs a subscription whose usage window is not shared
with other work, or builds stop more often at the limit.

**The token clock (23 December 2026).** Pressing **Build** or **Continue** lets
the Studio use that person's AI extension for that one programme until it is
finished or somebody presses **Stop**, also after they sign out. When the
subscription's allowance runs out, the Studio reads the time it opens again
from the AI's own message, shows a countdown and carries on by itself two
minutes after it. Where the message gives no time it tries again every hour.
It carries on by itself after a server restart as well. **Try now** does not
wait; **Stop** keeps everything written. It stops and waits for a person when
the token no longer works, the person's studio access is withdrawn or a piece
fails again after the automatic retry. Every automatic restart and every Stop
is in the audit trail. The deployment needs `DATABASE_ADMIN_URL` for the
clock to run.

**What the programme requires, research and design (23 December 2026).** The
programme's page sets out the purpose, the entry requirements, the outcomes,
the hours by component and what the provider must have, read from the
regulator's documents by rules. "Purpose", "Minimum entry requirements",
"Occupational Tasks", "Physical Requirements", "Human Resource Requirements"
and "Legal Requirements" are the headings it looks for. Before it writes a
study unit, the Studio works out how the unit is best taught. With Claude it
searches the web; every page it cites is opened and checked, and a fact whose
page does not hold is not used. The development notes list both. The order of
writing is: learning designs, handbook, workbooks, summatives, facilitation
plans, handouts, FISA or Mock EISA. A piece that misses a criterion is
corrected with one more activity or question; after two tries it is kept and
named in the check, for a person to put right.

**One logo on a first page (19 December 2026).** Roland: a first page never
shows two logos. Where the cover carries the logo or seal itself (the handbook,
the facilitation plans, Curious Clara, documents made with the
`curiosa-documents` skill), that page's header leaves its logo out; every other
page keeps it. A document whose first page has no logo of its own keeps the
header's logo there.

## 7a. Enrolling a list into a cohort (18 November 2026)

- **Where:** a cohort's page, **Learners**, "Add learners from a spreadsheet";
  or Cohorts, the spreadsheet import, choosing "And put them in" a cohort.
- **Who:** an administrator, and a skills development facilitator, who may
  create learners and no other role.
- **What happens:** each person in the sheet is created as a learner and added
  to the cohort, so enrolled on its study units. Anyone already on the
  platform under the same email is added to the cohort without being created
  again. The sheet needs the columns in section 7.
- **The QCTO's LEISA as the sheet** (D72, 2 December 2026): the platform
  recognises the LEISA template by its column headings (at least 30 of its 43)
  and keeps every column for each learner, against the qualification. It
  fills any empty field of the learner's profile from it, birth date and
  POPIA consent included, and never overwrites what is already there. The
  whole record shows on the learner's page, under **LEISA as submitted**, in
  the template's two phases: columns A to AJ, then AK to AP. The provider's
  own LEISA must keep the QCTO's headings unchanged; renamed headings are not
  recognised.
- **No passwords are shown** (D91, 3 December 2026): reading in a sheet no
  longer lists each person's password. Learners set their own from the
  cohort's welcome (section 7c).

## 7c. Welcoming a cohort's learners (3 December 2026)

- **Where:** a cohort's page, **Induction**, **Welcome learners** (moved from
  Learners on 4 December 2026, D99: the welcome is what gives access).
- **Who:** an administrator, and a skills development facilitator, who may
  enrol and create learners.
- **When:** pressed by hand once the cohort is ready to run (learners,
  calendar and class sessions in place), never on upload.
- **What happens:** every current learner is selected; clear the box beside
  anyone who should not receive it. An optional message (the first class,
  what to bring, whom to contact) goes above the link. Each selected learner
  receives an email, within minutes, with their own link to set a password.
  The link works once, within seven days; sending again replaces the earlier
  link. No password is kept, shown or sent, and the link is not kept once the
  email has gone.
- **Beside each learner:** Not sent, Sent (with the date), Sent with the link
  expired, Password set, or Signed in.
- **What it depends on:** each learner's correct email address, and the
  provider's outgoing mail set up (Settings, Mail). Until mail is set up the
  welcomes wait and go when it is.
- **Not yet:** documents attached to the welcome; the email says the
  programme's documents are on the platform once the learner signs in.

## 7b. Step-by-step guidance (2 December 2026)

- **Each person's own setting** (D77): **Your account**, **Guide me**, "Show
  step-by-step guidance". On for everyone until they turn it off.
- **With it on:** the mascot's line saying what to do next, on cohort and
  programme pages; the pointer beside the control to press; and a short
  explanation when you point at a step or a menu item.
- **With it off:** the step bars and progress maps stay, as the record of what
  is done and the way between pages; the mascot, the pointers and the hover
  explanations go.
- **Your day, step by step** (D77, Home): each role's daily routine in its
  usual order, with a tick where nothing is waiting, a count where something
  is, and the one next thing with its button. **Show every step** opens the
  whole round, role by role. The rounds:
  - **Administrator:** acknowledge new appeals; notify learners on the LEISA;
    finish setting up cohorts; see that every class has a register; follow up
    work waiting for assessors, moderators and workplace coaches.
  - **Facilitator:** since 16 December 2026 (D136) the facilitator's round is
    replaced by **lecture by lecture** steps above it. Every lecture is five
    steps: prepare the facilitation plan (agenda and resources), hold the
    session, mark the register, write the proceedings, give assessment
    feedback on the workbooks handed in. Each assigned cohort has a card with
    the lecture it is on, lectures held of all lectures and the five steps,
    each a link; the mascot names the most pressing step across all cohorts.
    A lecture counts as finished only when its register, proceedings and
    agenda are all in, because a QCTO monitoring visit asks to see the
    facilitation plans and the attendance registers. Lectures and revision
    sessions count; inductions, summatives and walk-ins do not.
  - **Assessor:** act on work moderation referred back; assess summatives;
    mark workbooks; arrange oral reassessments. Below the round, since 16
    December 2026 (D137), **Your cohorts**: a card for each cohort on the
    programmes you are named on as assessor (every cohort if you are named on
    none), showing how many summative decisions are settled, when each
    summative's results are released and a button to the oldest work
    waiting from that cohort. Name assessors on the programme's People so
    each sees only their own cohorts.
  - **Moderator:** moderate the sampled decisions; moderate assessment papers;
    consider appeals against results. Below it, **Your cohorts**, as for the
    assessor: each cohort on the programmes you are named on as moderator,
    its settled decisions, when each summative's results are released (they
    wait for your moderation) and a button to the oldest decision sampled.
  - **Learner:** attend today's class; supply missing documents; do what is
    due this week; carry on with your learning (since 17 December 2026: any
    work open with no date this week, so the round never says nothing is
    waiting while a workbook is open); read feedback; fill in feedback forms.
    Below the round, since 17 December 2026 (D137), **Your programme, step
    by step**: a card for each programme the learner is on, with its six
    stages in order, each a link to where it is done:
    1. Complete your enrolment form and documents (done when nothing is
       outstanding on the form and every enrolment document is supplied).
    2. Attend your induction (the cohort's induction session, or the
       learner's own induction date for a late joiner; done once attended,
       or once held with no register taken).
    3. Work through your study units (the next open step of the unit in hand,
       with a button straight to it).
    4. Receive your Statement of Results (done once the whole programme's
       statement is released, D108).
    5. Sit the external assessment (EISA), or the final assessment (FISA) for
       a skills programme: its date and the candidate number from the
       cohort's EISA page (D124); done when the outcome is recorded.
    6. Receive your certificate (done once the QCTO certificate is recorded,
       with the handover date where it was recorded, D126).
    A stage that waits on the provider or on a date says so and never holds
    the learner back from work they can do now. The programme's own page
    shows the same stages with the mascot and the button for the stage in
    hand. **For providers:** the stages are only as good as the records
    behind them: date the induction session, take its register, set the EISA
    date and candidate numbers, release statements and record certificates.
    Each learner's card then moves on by itself.
  - **Learner, in a study unit:** at the top of each study unit's page the
    mascot names the next step with its number ("Step 2 of 5: Workbook 1"),
    its due date and a button straight to it; a finished unit points to the
    next one. The workbooks and assessments are still listed in full below
    the theory guide.
  - **Skills development facilitator** (since 16 December 2026, D137):
    notify learners on the LEISA; complete learners' statutory details; give
    learners an induction date.
  - **Workplace coach:** sign the logbooks sent to you; follow up logbooks
    returned to learners.
  - **Line manager:** follow up overdue training; cover single points of
    failure.
  - The external verifier has no round: what it sees is open to it, not work
    waiting.
- **On the work pages** (marking, held learners, moderation, FISA, a class
  register): one line with that role's round, the next step and its button,
  or "Now" where the next step is the page already open.
- A step is done when nothing is waiting at it, worked out from the records;
  nobody ticks it. The other roles (workplace coach, line manager, skills
  development facilitator, external verifier) keep their dashboard alone.
  Hidden with the other guides when **Guide me** is off.

## 7. Adding people from a spreadsheet

- **Needed:** columns for first name, last name and email address at least,
  with headings on the first row (a title above them is tolerated). The
  learners may be on any sheet of the workbook; the sheet whose headings
  name people is used. An identity number column may be headed `ID #`.
- **Email is required.** Everybody signs in with their email address, so a
  list without an Email column cannot create anyone; the platform says so.
- **Without it:** nobody can be created from that sheet; the platform says
  which column it could not find.

## Qualification documents as folders, held results and assessor comments (24 December 2026)

- **Documents on a qualification's page (D142).** Whoever manages qualifications
  sees them as the Studio's folder tree, with the number in each folder. A
  document opens in the reader beside the same tree. Everyone else sees the list.
- **A cohort's summative result (D131)** stays off every learner screen until the
  cohort's results are released after moderation. Until then the learner reads
  that the work is handed in.
- **An assessor's comments on a summative reach the learner** with the result, on
  the returned paper. If the moderator changes the outcome, the assessor's
  comments are not shown. Assessors should write them for the learner.
- **Codes with nothing after them** in a curriculum document are left out and
  named in the notes. Check the document if a line is missing.
