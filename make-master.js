// make-master.js — run:  node make-master.js "your master password"
// Prints the MASTER line to paste into gradesheet.html (search for "const MASTER=").
// Only the salted hash goes into the app, never the password itself.
const crypto = require('crypto');
const pw = process.argv[2];
if (!pw || pw.length < 12) { console.error('Usage: node make-master.js "a password of 12+ characters"'); process.exit(1); }
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.pbkdf2Sync(Buffer.from(pw, 'utf8'), Buffer.from(salt, 'utf8'), 150000, 32, 'sha256').toString('hex');
console.log(`const MASTER={salt:'${salt}',hash:'${hash}'};`);
