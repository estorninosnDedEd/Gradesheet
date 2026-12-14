// chartx.js — writes a .pptx / .xlsx / .docx that holds ONE native chart (editable in Word, Excel and PowerPoint:
// right-click > Edit Data). No dependencies: a tiny ZIP writer + hand-written OOXML.
//   build(kind, spec) -> Buffer          kind: 'pptx' | 'xlsx' | 'docx'
//   spec: { type:'bar'|'pie', horiz:bool, title, sub, cats:[str], series:[{name, vals:[num|null]}],
//           dec:0|1|2, max:number(0 = auto), colors:['#rrggbb', ...] }
'use strict';
const zlib = require('zlib');

// ---------- zip ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) {                       // files: [[name, Buffer|string]], [Content_Types].xml first
  const parts = [], cen = []; let off = 0;
  for (const [name, d] of files) {
    const data = Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8'), nm = Buffer.from(name, 'utf8');
    const comp = zlib.deflateRawSync(data), crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);   // 1980-01-01
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, nm, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    cen.push(ch, nm);
    off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ---------- helpers ----------
const X = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rels = list => HEAD + `<Relationships xmlns="${PKG}">${list.map(([id, t, tg]) => `<Relationship Id="${id}" Type="${t.startsWith('http') ? t : REL + '/' + t}" Target="${tg}"/>`).join('')}</Relationships>`;
const col = i => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const hex = (c, i) => String(c || '').replace('#', '').match(/^[0-9a-fA-F]{6}$/) ? String(c).replace('#', '').toUpperCase() : ['F0A500', '3B82C4', '3AA17E', 'B94A82', '8A6FD1', 'D9693A', '5F9EA0', 'A3A33A', '8C8C8C'][i % 9];

function clean(spec) {
  const cats = (spec.cats || []).map(String).slice(0, 200);
  const series = (spec.series || []).slice(0, 12).map((s, i) => ({ name: String(s.name || 'Series ' + (i + 1)), vals: cats.map((_, k) => { const v = s.vals && s.vals[k]; return v == null || v === '' || isNaN(+v) ? null : +v }) }));
  if (!cats.length || !series.length) throw new Error('There is nothing to chart.');
  return { type: spec.type === 'pie' ? 'pie' : 'bar', horiz: !!spec.horiz, title: String(spec.title || 'Chart'), sub: String(spec.sub || ''), cats, series,
    dec: Math.max(0, Math.min(3, +spec.dec || 0)), max: +spec.max > 0 ? +spec.max : 0, colors: (spec.colors || []).map(String) };
}

// ---------- worksheet (also the data behind the chart) ----------
function sheetXml(sp, withDrawing) {
  const cell = (r, c, v) => v == null ? '' : typeof v === 'number' ? `<c r="${col(c)}${r}"><v>${v}</v></c>` : `<c r="${col(c)}${r}" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
  const rows = [`<row r="1">${sp.series.map((s, j) => cell(1, j + 1, s.name)).join('')}</row>`];
  sp.cats.forEach((c, i) => rows.push(`<row r="${i + 2}">${cell(i + 2, 0, c)}${sp.series.map((s, j) => cell(i + 2, j + 1, s.vals[i])).join('')}</row>`));
  return HEAD + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_R}"><cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="${sp.series.length + 1}" width="16" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData>${withDrawing ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}
const wbFiles = (sp, withDrawing) => [
  ['xl/workbook.xml', HEAD + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', rels([['rId1', 'worksheet', 'worksheets/sheet1.xml']])],
  ['xl/worksheets/sheet1.xml', sheetXml(sp, withDrawing)],
];
const CT = (defaults, overrides) => HEAD + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${defaults}${overrides.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`;
const T_WS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', T_SH = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const T_CH = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml';
const XLSX_DEF = '<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>';

// embedded workbook (what "Edit Data" opens inside Word / PowerPoint)
const embedded = sp => zip([['[Content_Types].xml', CT('', [['/xl/workbook.xml', T_WS], ['/xl/worksheets/sheet1.xml', T_SH]])],
  ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])], ...wbFiles(sp, false)]);

// ---------- the chart part ----------
function chartXml(sp, external) {
  const n = sp.cats.length, fmt = sp.dec ? '0.' + '0'.repeat(sp.dec) : '0', pie = sp.type === 'pie';
  const strCache = arr => `<c:strCache><c:ptCount val="${arr.length}"/>${arr.map((v, i) => `<c:pt idx="${i}"><c:v>${X(v)}</c:v></c:pt>`).join('')}</c:strCache>`;
  const numCache = arr => `<c:numCache><c:formatCode>${fmt}</c:formatCode><c:ptCount val="${arr.length}"/>${arr.map((v, i) => v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache>`;
  const fill = h => `<c:spPr><a:solidFill><a:srgbClr val="${h}"/></a:solidFill></c:spPr>`;
  const lblTx = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1000"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const dl = pie
    ? `<c:dLbls><c:numFmt formatCode="0%" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${lblTx}<c:dLblPos val="bestFit"/><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="1"/><c:showBubbleSize val="0"/><c:showLeaderLines val="1"/></c:dLbls>`
    : `<c:dLbls><c:numFmt formatCode="${fmt}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${lblTx}<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
  const ser = sp.series.map((s, j) => {
    const L = col(j + 1);
    const head = `<c:idx val="${j}"/><c:order val="${j}"/><c:tx><c:strRef><c:f>Sheet1!$${L}$1</c:f>${strCache([s.name])}</c:strRef></c:tx>`;
    const data = `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${n + 1}</c:f>${strCache(sp.cats)}</c:strRef></c:cat><c:val><c:numRef><c:f>Sheet1!$${L}$2:$${L}$${n + 1}</c:f>${numCache(s.vals)}</c:numRef></c:val>`;
    if (pie) return `<c:ser>${head}${sp.cats.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${hex(sp.colors[i], i)}"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join('')}${dl}${data}</c:ser>`;
    return `<c:ser>${head}${fill(hex(sp.colors[j], j))}<c:invertIfNegative val="0"/>${dl}${data}</c:ser>`;
  }).join('');
  const sc = `<c:scaling><c:orientation val="minMax"/>${sp.max ? `<c:max val="${sp.max}"/>` : ''}<c:min val="0"/></c:scaling>`;
  const plot = pie
    ? `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>`
    : `<c:barChart><c:barDir val="${sp.horiz ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="60"/><c:axId val="50010"/><c:axId val="50020"/></c:barChart>` +
      `<c:catAx><c:axId val="50010"/><c:scaling><c:orientation val="${sp.horiz ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${sp.horiz ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="50020"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
      `<c:valAx><c:axId val="50020"/>${sc}<c:delete val="0"/><c:axPos val="${sp.horiz ? 'b' : 'l'}"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${fmt}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="50010"/><c:crosses val="${sp.horiz ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;
  const title = `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1600" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1600" b="1"/><a:t>${X(sp.title)}</a:t></a:r></a:p>${sp.sub ? `<a:p><a:pPr><a:defRPr sz="1000" b="0"/></a:pPr><a:r><a:rPr lang="en-US" sz="1000" b="0"/><a:t>${X(sp.sub)}</a:t></a:r></a:p>` : ''}</c:rich></c:tx><c:overlay val="0"/></c:title>`;
  const legend = pie || sp.series.length > 1 ? `<c:legend><c:legendPos val="${pie ? 'r' : 'b'}"/><c:overlay val="0"/></c:legend>` : '';
  return HEAD + `<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:date1904 val="0"/><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>${external ? '<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>' : ''}</c:chartSpace>`;
}
const chartRels = rels([['rId1', 'package', '../embeddings/Microsoft_Excel_Sheet1.xlsx']]);

// ---------- .xlsx ----------
function buildXlsx(sp) {
  const w = Math.max(560, Math.min(900, sp.cats.length * 70)) , h = 340, EMU = 9525;
  const drawing = HEAD + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${NS_A}"><xdr:oneCellAnchor><xdr:from><xdr:col>${sp.series.length + 2}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${(sp.type === 'pie' ? 640 : w) * EMU}" cy="${(sp.horiz ? Math.max(h, sp.cats.length * 26 + 120) : h) * EMU}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
  return zip([
    ['[Content_Types].xml', CT('', [['/xl/workbook.xml', T_WS], ['/xl/worksheets/sheet1.xml', T_SH], ['/xl/drawings/drawing1.xml', 'application/vnd.openxmlformats-officedocument.drawing+xml'], ['/xl/charts/chart1.xml', T_CH]])],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ...wbFiles(sp, true),
    ['xl/worksheets/_rels/sheet1.xml.rels', rels([['rId1', 'drawing', '../drawings/drawing1.xml']])],
    ['xl/drawings/drawing1.xml', drawing],
    ['xl/drawings/_rels/drawing1.xml.rels', rels([['rId1', 'chart', '../charts/chart1.xml']])],
    ['xl/charts/chart1.xml', chartXml(sp, false)],
  ]);
}

// ---------- .pptx ----------
const THEME = HEAD + `<a:theme xmlns:a="${NS_A}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
function buildPptx(sp) {
  const slide = HEAD + `<p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:cSld><p:spTree>${GRP}<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="Chart 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="609600" y="457200"/><a:ext cx="10972800" cy="5943600"/></p:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" r:id="rId2"/></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  const master = HEAD + `<p:sldMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;
  const layout = HEAD + `<p:sldLayout xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const pres = HEAD + `<p:presentation xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const P = 'application/vnd.openxmlformats-officedocument.presentationml.';
  return zip([
    ['[Content_Types].xml', CT(XLSX_DEF, [['/ppt/presentation.xml', P + 'presentation.main+xml'], ['/ppt/slideMasters/slideMaster1.xml', P + 'slideMaster+xml'], ['/ppt/slideLayouts/slideLayout1.xml', P + 'slideLayout+xml'], ['/ppt/slides/slide1.xml', P + 'slide+xml'], ['/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml'], ['/ppt/charts/chart1.xml', T_CH]])],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', pres],
    ['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'slide', 'slides/slide1.xml'], ['rId3', 'theme', 'theme/theme1.xml']])],
    ['ppt/slideMasters/slideMaster1.xml', master],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml', layout],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
    ['ppt/theme/theme1.xml', THEME],
    ['ppt/slides/slide1.xml', slide],
    ['ppt/slides/_rels/slide1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'chart', '../charts/chart1.xml']])],
    ['ppt/charts/chart1.xml', chartXml(sp, true)],
    ['ppt/charts/_rels/chart1.xml.rels', chartRels],
    ['ppt/embeddings/Microsoft_Excel_Sheet1.xlsx', embedded(sp)],
  ]);
}

// ---------- .docx ----------
function buildDocx(sp) {
  const EMU = 9525, cx = 6 * 96 * EMU, cy = (sp.horiz ? Math.max(3.4, Math.min(8, sp.cats.length * .28 + 1.4)) : 3.6) * 96 * EMU;
  const doc = HEAD + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${NS_R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="${NS_A}" xmlns:c="${NS_C}"><w:body><w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${Math.round(cx)}" cy="${Math.round(cy)}"/><wp:docPr id="1" name="Chart 1"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${NS_C}"><c:chart r:id="rId1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    ['[Content_Types].xml', CT(XLSX_DEF, [['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'], ['/word/charts/chart1.xml', T_CH]])],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'word/document.xml']])],
    ['word/document.xml', doc],
    ['word/_rels/document.xml.rels', rels([['rId1', 'chart', 'charts/chart1.xml']])],
    ['word/charts/chart1.xml', chartXml(sp, true)],
    ['word/charts/_rels/chart1.xml.rels', chartRels],
    ['word/embeddings/Microsoft_Excel_Sheet1.xlsx', embedded(sp)],
  ]);
}

function build(kind, spec) {
  const sp = clean(spec || {});
  if (kind === 'xlsx') return buildXlsx(sp);
  if (kind === 'docx') return buildDocx(sp);
  return buildPptx(sp);
}
module.exports = { build };
