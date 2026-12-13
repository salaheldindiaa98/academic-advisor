# Etcetera — academic advising workspace

There is always more. Learn the way you already scroll.

A single-page advising workspace for the Galala pharmacy (PharmD) programme. It answers four questions for a student:

1. **What do I register next term?** — the enrollment plan, with failed courses first, prerequisites and season checked, and a reason for every course left out.
2. **What is my CGPA if I get grade X in course Y?** — the GPA calculator and the future-grade matrix (CGPA > 1, CGPA > 2, graduation term for each grade).
3. **If I don't improve old courses, what year do I graduate and how much later than my cohort?** — the three scenarios, compared against the normal semester-10 finish.
4. **If I skip these courses, will I have anything to register next term?** — the term-by-term plans in the scenario planner, which say when nothing eligible can be scheduled.

Reports: committee PDF, CGPA < 2.00 Excel and Word, per-student report packages, plans CSV. All generated in the browser.

## Working with the student data

The app keeps its work in the browser. The data file in Google Drive is the shared copy.

**A colleague, first time**

1. Open the site link.
2. Press **تحديث بيانات الطلاب · Update student data**.
3. Sign in with the Google account Dr. Salah added to the advisors list.
4. The students, plans and notes load.

**During the session**

Changes save by themselves: to this browser immediately, and to Drive a few seconds later. The status line says which.

**Before closing**

Press **Update student data** once more if the status line shows a pending save. It is safe to press at any time.

**Working on a laptop with no Drive access**

Use **Save a copy to this device** and **Open a file from this device**. Those two buttons move the same file by hand.

**Two people at once**

The file is last-write-wins per save. Practically: whoever saves last replaces the file. So agree who is editing, and press **Update student data** when you sit down, not before you finish. If two people must work the same day, each one should finish, save, and tell the other to press Update before continuing.

## What lives where

| Path | What it is |
| --- | --- |
| `index.html` | the app itself, unchanged from the original single-file build plus the data panel |
| `assets/drive-sync.js` | Google sign-in, Drive read/write, the advisors list |
| `assets/drive-sync.css` | styles for the data panel |
| `config.js` | the Google client ID and the Drive file name |

The student data never sits in this repository. It lives in one JSON file in Dr. Salah's Google Drive, named in `config.js`.

## One-time Google setup (Dr. Salah)

The site cannot read his Drive until this is done once. It takes about ten minutes and needs no card.

1. Go to console.cloud.google.com and sign in with the Google account that will hold the student data.
2. Top bar → project selector → **New project** → name it `academic-advisor` → **Create**.
3. Make sure the new project is selected, then **APIs & Services → Library** → search **Google Drive API** → **Enable**.
4. **APIs & Services → OAuth consent screen** (or *Google Auth Platform → Get started*): app name `Academic Advisor`, user support email = his address, audience **External**, developer contact = his address → Save.
5. On the same screen open **Audience** (or *Test users*) → **Add users** → add his own Gmail address. This is the list that decides who may sign in.
6. **APIs & Services → Credentials → Create credentials → OAuth client ID** → application type **Web application**.
7. Under **Authorised JavaScript origins** press **Add URI** and paste the site origin (for example `https://salaheldindiaa98.github.io`). No redirect URI is needed.
8. Press **Create**, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
9. Send that client ID to Instinct. It gets pasted into `config.js` and the site starts reading and writing Drive.

The client ID is not a secret: it is visible in the page source by design. The client *secret* is not used by this app at all.
