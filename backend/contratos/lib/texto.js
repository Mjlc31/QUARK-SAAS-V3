// Extrai o texto de um .docx, um parágrafo por item (usado na regressão e na tela de assinatura).
// Reproduz o que o Word mostra: numeração automática (a., i., I.), quebras de linha e trechos em negrito.
const PizZip = require('pizzip');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENT[e]);

const ROMANOS = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const romano = (n) => ROMANOS.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const letra = (n) => (n > 26 ? letra(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(97 + ((n - 1) % 26));
const FORMATOS = {
  decimal: String, lowerLetter: letra, upperLetter: (n) => letra(n).toUpperCase(),
  lowerRoman: romano, upperRoman: (n) => romano(n).toUpperCase(),
};

/** numId → { ilvl → { start, fmt, texto } } a partir do numbering.xml. */
function lerNumeracao(zip) {
  const xml = zip.file('word/numbering.xml')?.asText() || '';
  const abstratos = {};
  for (const [a, id] of xml.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)"[\s\S]*?<\/w:abstractNum>/g)) {
    abstratos[id] = {};
    for (const [nivel, ilvl] of a.matchAll(/<w:lvl w:ilvl="(\d+)"[\s\S]*?<\/w:lvl>/g)) {
      abstratos[id][ilvl] = {
        start: Number(nivel.match(/<w:start w:val="(\d+)"/)?.[1] ?? 1),
        fmt: nivel.match(/<w:numFmt w:val="(\w+)"/)?.[1] ?? 'decimal',
        texto: decode(nivel.match(/<w:lvlText w:val="([^"]*)"/)?.[1] ?? ''),
      };
    }
  }
  const nums = {};
  for (const [, numId, absId] of xml.matchAll(/<w:num w:numId="(\d+)"[^>]*>\s*<w:abstractNumId w:val="(\d+)"/g)) nums[numId] = abstratos[absId];
  return nums;
}

const negrito = (rPr) => /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(rPr);

/** [{ texto, numero, trechos: [{ texto, negrito }] }] — numero é o rótulo da lista ("a.", "I.") ou ''. */
function estrutura(buffer) {
  const zip = new PizZip(buffer);
  const xml = zip.file('word/document.xml').asText();
  const numeracao = lerNumeracao(zip);
  const contadores = {};
  const saida = [];
  for (const p of xml.split(/<\/w:p>/)) {
    const trechos = [];
    for (const [, rPr = '', corpo] of p.matchAll(/<w:r(?:\s[^>]*)?>(?:<w:rPr>([\s\S]*?)<\/w:rPr>)?([\s\S]*?)<\/w:r>/g)) {
      const t = [...corpo.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>/g)]
        .map((m) => (m[1] !== undefined ? decode(m[1]) : m[0].startsWith('<w:tab') ? '\t' : '\n')).join('');
      if (!t) continue;
      const b = negrito(rPr);
      const ultimo = trechos[trechos.length - 1];
      if (ultimo && ultimo.negrito === b) ultimo.texto += t;
      else trechos.push({ texto: t, negrito: b });
    }
    const texto = trechos.map((t) => t.texto).join('').trim();
    if (!texto) continue;
    let numero = '';
    const numPr = p.match(/<w:numPr>[\s\S]*?<\/w:numPr>/)?.[0];
    if (numPr) {
      const numId = numPr.match(/<w:numId w:val="(\d+)"/)?.[1];
      const ilvl = Number(numPr.match(/<w:ilvl w:val="(\d+)"/)?.[1] ?? 0);
      const nivel = numeracao[numId]?.[ilvl];
      if (nivel && FORMATOS[nivel.fmt]) {
        const c = (contadores[numId] ||= []);
        c[ilvl] = (c[ilvl] ?? nivel.start - 1) + 1;
        c.length = ilvl + 1; // níveis abaixo recomeçam
        numero = nivel.texto.replace(`%${ilvl + 1}`, FORMATOS[nivel.fmt](c[ilvl]));
      }
    }
    saida.push({ texto, numero, trechos: aparar(trechos) });
  }
  return saida;
}

function aparar(trechos) {
  const t = trechos.map((x) => ({ ...x }));
  t[0].texto = t[0].texto.trimStart();
  t[t.length - 1].texto = t[t.length - 1].texto.trimEnd();
  return t.filter((x) => x.texto);
}

const paragrafos = (buffer) => estrutura(buffer).map((p) => (p.numero ? `${p.numero} ${p.texto}` : p.texto));

module.exports = { paragrafos, estrutura };
