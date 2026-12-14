# Gradesheet

A free desktop app for Filipino teachers to keep grades, attendance and learner records in one place, and to print the DepEd forms that come out of them.

Your class lives in a single `.gradesheet` file on your own computer. There is no account, no sign-in and no server. Keep the file on a USB drive or in a cloud folder and open it anywhere you install the app.

## Features

**Gradesheet**
- Three terms plus an automatic final grade, with subjects and weighted components.
- Grading rules you control: passing grade, formulas and rounding, each with a sample so a committee can check the arithmetic.
- Failing grades highlighted, row and column highlighting, and a lock on finished subjects to prevent accidental edits.
- Academic distinctions (honors) with your own levels and eligibility rules.

**Learners**
- Import the SF1 straight from LIS (`.xls`, `.xlsx` or `.csv`), or paste rows from a spreadsheet.
- Student profiles, enrollment, unenrollment and re-enrollment with the reasons recorded.
- Paste grades from Excel with a preview before anything is saved.

**Attendance**
- A monthly attendance grid with days without classes and term dates.
- SF2 generation.
- Per-learner attendance statistics.

**Statistics and reports**
- Grade and attendance statistics for each learner, with class comparisons.
- Printable reports: term gradesheets, average and percentage of passing, rankings, summary of grades, SF2 and SF9 report cards.
- **Parent report:** a one-learner, print-ready report for parent-teacher conferences and grade disputes. It shows grades, charts, how each grade was computed, attendance and an optional record of grade changes. Right-click a learner's name and choose *Parent report…*.
- Tables and charts you can copy, or export to PowerPoint, Excel and Word.
- Save any report as a PDF, or print it.

**Safety**
- Saves automatically as you work.
- A daily backup copy (the last 30) kept in the app's own folder, plus optional automatic backup to a folder you choose.
- Optional file password (stored only as a salted hash).
- A Grading settings tab that stays locked until you confirm or enter the password.
- Undo and redo.

**Staying current**
- Updates download quietly in the background, with the progress shown in the status bar.
- After an update, a *What's new* window lists what changed.

## Install

1. Go to the [Releases](../../releases) page.
2. Download the latest Windows installer and run it.
3. Open Gradesheet. The setup guide walks you through your class details, grading rules, subjects and SF1 import.

The installed app checks GitHub for new versions on its own and installs them when you restart.

## Your data

- Everything is stored in your `.gradesheet` file and the backups described above.
- Nothing is uploaded anywhere. The only network activity is checking GitHub for app updates.
- Keep a backup copy of your file, and write your file password down if you set one. A forgotten password cannot be read back.

## Customizing logos

The app looks for these files in an `assets` folder, either next to the app or in the app's user data folder:

| File | Used for |
| --- | --- |
| `deped-seal.png` | DepEd seal in report headers |
| `deped-wordmark.png` | DepEd wordmark |
| `school-logo.png` | Your school logo (or set it in *Settings → Class → Logos*) |
| `gcash-qr.png` | The QR code shown in *Settings → Donate* |

PNG with a transparent background works best. Built-in DepEd copies are used if the files are missing.

## Run from source

Requires [Node.js](https://nodejs.org/).

```bash
npm install
npm start
```

Automatic updates only work in the installed app, never when running from source.

The project is three files that matter most:

- `main.js`: the Electron main process (windows, files, printing, updates)
- `preload.js`: the only bridge between the page and the operating system
- `gradesheet.html`: the whole interface

## Releasing an update

1. Raise `version` in `package.json`.
2. Build the installer and publish a GitHub release for that version.
3. Write the release description in plain language, with a short heading and bullet points. This text is shown to teachers as *What's new* the first time they open the updated app.

## Support the project

Gradesheet is free, with no ads and no locked features. If it has saved you time and you would like to help keep it going, there is a GCash QR code under *Settings → Donate* in the app. Sharing it with a fellow teacher and sending suggestions help just as much.

## Feedback

Found a bug or have an idea? Please [open an issue](../../issues).

## Disclaimer

Gradesheet follows published DepEd guidance (including DepEd Order No. 015, s. 2026 for descriptors and DepEd Order No. 36, s. 2016 for honors) as checked when each version was built. It is not an official DepEd product. Always confirm rules and printed forms against the latest DepEd issuance and your school head before submitting.

## License

Add your license here.
