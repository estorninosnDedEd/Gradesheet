// Turns your private patrons.txt into the list shipped inside gradesheet.html.
// Leave out middle names (middle initials and titles are ignored anyway).
// One patron per line:  Full Name | Initials shown      e.g.  Juan Dela Cruz | J. Dela Cruz
// Run from the project folder:  node tools/make-patrons.js
const fs = require('fs'), crypto = require('crypto');
const norm = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter(w => w.length > 1 && !/^(lpt|maed|phd|edd|mr|mrs|ms|sir|maam)$/.test(w)).sort().join(' ');
const list = fs.readFileSync('patrons.txt', 'utf8').split(/\r?\n/).filter(l => l.trim()).map(l => {
  const [full, shown] = l.split('|').map(x => (x || '').trim());
  if (!full || !shown) throw new Error('Each line needs "Full Name | Initials": ' + l);
  return { n: shown, h: crypto.createHash('sha256').update('eg-patron:' + norm(full)).digest('hex') };
});
const re = /(\/\*PATRONS\*\/)[\s\S]*?(\/\*END-PATRONS\*\/)/, html = fs.readFileSync('gradesheet.html', 'utf8');
if (!re.test(html)) throw new Error('Patron markers not found in gradesheet.html');
fs.writeFileSync('gradesheet.html', html.replace(re, (_, a, b) => a + JSON.stringify(list).replace(/</g, '\\u003c') + b));
console.log(list.length + ' patron(s) written');
