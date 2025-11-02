// scripts/build-naf-json.js
import fs from 'fs';
import path from 'path';
import xlsx from 'xlsx';

const inFile  = path.resolve('data/naf_rev2.xls');                // XLS INSEE téléchargé
const outFile = path.resolve('../frontend/src/nafData.json');     // sortie pour le front

// code classe/sous-classe de type "43.21A"
const isClasse = (code) => typeof code === 'string' && /^[0-9]{2}\.[0-9]{2}[A-Z]$/.test(code.trim());

// Nettoyage label
const clean = (s) => String(s || '')
  .replace(/\s+/g, ' ')
  .replace(/\s*–\s*/g, ' – ')
  .trim();

// Heuristique pour trouver la meilleure colonne "libellé"
function pickLabel(row, codeKey) {
  // Clés candidates par noms usuels
  const prefKeys = [
    'Libellé', 'Libelle', 'Intitulé', 'Intitule',
    'Libellé long', 'Libellé court', 'Libellé abrégé',
    'Intitulé en clair', 'Libelle en clair',
  ];

  // 1) Cherche par nom de clé (insensible aux accents/majuscules)
  const keys = Object.keys(row);
  const norm = (k) => k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const byName = keys.find(k => prefKeys.map(norm).includes(norm(k)));
  if (byName && row[byName]) return clean(row[byName]);

  // 2) Sinon : prends le champ texte le plus long (hors code et hors champs vides)
  let best = '';
  for (const k of keys) {
    if (k === codeKey) continue;
    const v = row[k];
    if (typeof v === 'string') {
      const val = clean(v);
      if (val && val !== row[codeKey] && val.length > best.length) best = val;
    }
  }
  return best || ''; // peut rester vide si vraiment rien
}

function main() {
  if (!fs.existsSync(inFile)) {
    console.error(`❌ Fichier introuvable : ${inFile}\nPlace le XLS INSEE dans backend/data/naf_rev2.xls`);
    process.exit(1);
  }

  const wb = xlsx.readFile(inFile);
  const sh = wb.Sheets[wb.SheetNames[0]];
  const rows = xlsx.utils.sheet_to_json(sh, { defval: '' });

  if (!rows.length) {
    console.error('❌ Le fichier XLS ne contient aucune ligne lisible.');
    process.exit(1);
  }

  // Détection automatique de la colonne code
  const sample = rows[0];
  const codeKeyGuess =
    Object.keys(sample).find(k => /code/i.test(k)) ||
    Object.keys(sample)[0];

  const map = new Map(); // évite doublons de codes
  for (const r of rows) {
    const rawCode = String(r[codeKeyGuess] || '').trim();
    if (!isClasse(rawCode)) continue;

    const code = rawCode; // ex: "43.21A"
    const label = pickLabel(r, codeKeyGuess);

    // Parfois label vide : on laisse tomber cette ligne (ou garde code seul si tu veux)
    if (!label) continue;

    map.set(code, { code, label });
  }

  const naf = Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code, 'fr'));
  fs.writeFileSync(outFile, JSON.stringify(naf, null, 2), 'utf8');

  console.log(`✅ Écrit ${naf.length} codes NAF (code + libellé) -> ${outFile}`);
  // Affiche un aperçu
  console.log(naf.slice(0, 5));
}

main();
