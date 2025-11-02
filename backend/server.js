// =======================
//  ELY SIRENE BACKEND (INSEE v3.11 + API Key)
// =======================

import express from "express";
import fetch from "node-fetch";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Parser as Json2CsvParser } from "json2csv";
import ExcelJS from "exceljs";
import Database from "better-sqlite3";
import { v4 as uuidv4 } from "uuid";
import nodemailer from "nodemailer";

// --- CONFIG DE BASE ---
const app = express();
app.use(cors());
app.use(express.json());
const PORT = process.env.PORT || 4000;

// --- ENV ---
const JWT_SECRET = process.env.JWT_SECRET || "change-me";
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
const BING_API_KEY = process.env.BING_API_KEY || '';

// INSEE (nouveau modèle : clé API via header)
// On garde client_id/secret en fallback éventuel (non utilisé si INSEE_API_KEY est présent)
const INSEE_API_KEY = process.env.INSEE_API_KEY || "";
const INSEE_CLIENT_ID = process.env.INSEE_CLIENT_ID || "";
const INSEE_CLIENT_SECRET = process.env.INSEE_CLIENT_SECRET || "";

// Base URL REST JSON (pas le portail HTML)
const INSEE_BASE_URL =
  process.env.INSEE_BASE_URL || "https://api.insee.fr/api-sirene/3.11";

// --- DATABASE (SQLite) ---
const db = new Database("data.db");
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','operator')),
  created_at TEXT NOT NULL
)`);

db.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
)`);

// Seeder admin initial depuis ENV (si fourni)
if (process.env.AUTH_EMAIL && process.env.AUTH_PASSWORD_HASH) {
  const exists = db.prepare("SELECT 1 FROM users WHERE email=?").get(process.env.AUTH_EMAIL);
  if (!exists) {
    db.prepare("INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?,?,?,?,?)")
      .run(uuidv4(), process.env.AUTH_EMAIL, process.env.AUTH_PASSWORD_HASH, "admin", new Date().toISOString());
    console.log("✅ Admin créé :", process.env.AUTH_EMAIL);
  }
}
const EFFECTIFS_CODESETS = {
  "":       [],
  "1_10":   ["01","02","03","11"],   // 1-2, 3-5, 6-9, 10-19
  "11_20":  ["11","12"],             // 10-19, 20-49
  "20_30":  ["12"],                  // 20-49
  "31_50":  ["12"],                  // 20-49
  "51_100": ["21"],                  // 50-99
  "101_200":["22"],                  // 100-199
  "200_499":["31","32"],             // 200-249, 250-499
  "500_999":["41"],                  // 500-999
  "1000p":  ["42","51","52","53"],   // 1000+, 2000+, 5000+, 10000+
};

// --- HELPER OAuth INSEE (fallback si pas de clé API) ---
async function getInseeToken() {
  if (!INSEE_CLIENT_ID || !INSEE_CLIENT_SECRET) return null;
  try {
    const creds = Buffer.from(`${INSEE_CLIENT_ID}:${INSEE_CLIENT_SECRET}`).toString("base64");
    const res = await fetch("https://api.insee.fr/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${creds}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json.access_token;
  } catch {
    return null;
  }
}
// --- Helpers LinkedIn (choisit SERPAPI si dispo, sinon BING)
async function lookupLinkedInSerpApi(query) {
  const key = process.env.SERPAPI_KEY;
  if (!key) return null;
  const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query)}&api_key=${key}`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const j = await r.json();
  return j?.organic_results?.[0]?.link || null;
}

async function lookupLinkedInBing(query) {
  const key = process.env.BING_API_KEY;
  if (!key) return null;
  const url = 'https://api.bing.microsoft.com/v7.0/search?q=' + encodeURIComponent(query);
  const r = await fetch(url, { headers: { 'Ocp-Apim-Subscription-Key': key } });
  if (!r.ok) return null;
  const j = await r.json();
  const p = j?.webPages?.value || [];
  const hit = p.find(x => x.url?.includes('linkedin.com/in')) || p[0];
  return hit?.url || null;
}

async function lookupLinkedInUnified({ name, company }) {
  const base = name ? `site:linkedin.com/in "${name}" "${company||''}"`
                    : `site:linkedin.com/in ("gérant" OR "président" OR "CEO") "${company||''}"`;
  // 1) SerpApi si dispo
  const s = await lookupLinkedInSerpApi(base);
  if (s) return s;
  // 2) Bing si dispo
  const b = await lookupLinkedInBing(base);
  if (b) return b;
  return null;
}

const sleep = (ms)=> new Promise(r=>setTimeout(r, ms));

// --- AUTH MIDDLEWARES ---
function requireAuth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Non authentifié" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch {
    return res.status(401).json({ error: "Token invalide" });
  }
}
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Non authentifié" });
    if (req.user.role !== role) return res.status(403).json({ error: "Interdit" });
    next();
  };
}

// --- LOGIN / USERS / RESET PASSWORD ---
app.post("/api/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email et mot de passe requis" });
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!user) return res.status(401).json({ error: "Identifiants invalides" });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "Identifiants invalides" });
  const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: "12h" });
  res.json({ token, role: user.role });
});

app.post("/api/users", requireAuth, requireRole("admin"), async (req, res) => {
  const { email, password, role } = req.body || {};
  if (!email || !password || !["admin", "operator"].includes(role))
    return res.status(400).json({ error: "Champs invalides" });
  const hash = await bcrypt.hash(password, 10);
  try {
    db.prepare("INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?,?,?,?,?)")
      .run(uuidv4(), email, hash, role, new Date().toISOString());
    res.json({ ok: true });
  } catch (e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({ error: "Email déjà existant" });
    throw e;
  }
});

app.post("/api/request-password-reset", async (req, res) => {
  const { email } = req.body || {};
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email || "");
  if (!user) return res.json({ ok: true });
  const token = uuidv4();
  const expires = Date.now() + 1000 * 60 * 30; // 30 min
  db.prepare("INSERT INTO password_resets (token,user_id,expires_at) VALUES (?,?,?)")
    .run(token, user.id, expires);

  if (process.env.SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: false,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    const resetUrl = `${FRONTEND_URL}/reset?token=${token}`;
    await transporter.sendMail({
      from: process.env.SMTP_FROM || "no-reply@elly.energy",
      to: email,
      subject: "Réinitialisation du mot de passe",
      text: `Cliquez ici pour réinitialiser votre mot de passe : ${resetUrl}`,
    });
  }
  res.json({ ok: true });
});

app.post("/api/reset-password", async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!token || !newPassword) return res.status(400).json({ error: "Paramètres manquants" });
  const row = db.prepare("SELECT * FROM password_resets WHERE token=?").get(token);
  if (!row || row.expires_at < Date.now()) return res.status(400).json({ error: "Lien expiré ou invalide" });
  const hash = await bcrypt.hash(newPassword, 10);
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hash, row.user_id);
  db.prepare("DELETE FROM password_resets WHERE token=?").run(token);
  res.json({ ok: true });
});

// --- OUTILS REQUÊTE INSEE ---

// Normalise le NAF: "4321A" -> "43.21A" ; "43.21A" laissé tel quel
function normalizeNaf(naf) {
  const m = /^(\d{2})\.?(\d{2})([A-Z])$/i.exec(String(naf||"").trim());
  return m ? `${m[1]}.${m[2]}${m[3].toUpperCase()}` : String(naf||"").trim();
}

function buildSirenQuery(filters) {
  const parts = [];

  // SIREN
  if (filters.siren) {
    const sir = String(filters.siren).replace(/\D/g, '');
    if (sir.length === 9) parts.push(`siren:${sir}`);
  }

  // NAF (avec date param dans l'URL, donc SANS periode(...))
  if (filters.naf) {
  const naf = normalizeNaf(filters.naf);
  if (naf) parts.push(`periode(activitePrincipaleEtablissement:"${naf}")`);
}


  // Raison sociale (PM)
  if (filters.raison_sociale) {
    const val = String(filters.raison_sociale).replace(/"/g, '\\"').trim();
    if (val) parts.push(`uniteLegale.denominationUniteLegale:"${val}"`);
  }

  // État A/F
  if (filters.etat === "A" || filters.etat === "F") {
    parts.push(`etatAdministratifEtablissement:${filters.etat}`);
  }

  // Siège true/false
  if (filters.siege === "true" || filters.siege === "false") {
    parts.push(`etablissementSiege:${filters.siege}`);
  }

  // ---- Effectifs (TEMPORARY OFF from q; handled server-side after fetch)
// const ranges = String(filters.effectifs_ranges || '').split(',').filter(Boolean);
// if (ranges.length) {
//   ... (on n’ajoute rien à parts pour éviter le 400 SIRENE)
// }


  // ---- Départements (multi -> OR sur CP préfixés)
  const deps = String(filters.departements || '').split(',').filter(Boolean);
  if (deps.length) {
    const orCp = deps.map(d => `codePostalEtablissement:${d.trim().toUpperCase()}*`).join(' OR ');
    parts.push(`(${orCp})`);
  }

  // ---- Final
  const q = parts.join(' AND ');
  console.log('[buildQ]', q); // debug
  return q;
}


async function makeInseeHeaders() {
  const h = { Accept: "application/json" };
  if (INSEE_API_KEY) {
    h["X-INSEE-Api-Key-Integration"] = INSEE_API_KEY;
    return h;
  }
  const token = await getInseeToken();
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

async function callSirene(urlObj) {
  const headers = await makeInseeHeaders();
  const r = await fetch(urlObj.toString(), { headers });
  const ct = r.headers.get("content-type") || "";
  const text = await r.text();
  if (!r.ok) throw new Error(`Erreur SIRENE ${r.status}: ${text.slice(0, 300)}`);
  if (!ct.includes("application/json")) throw new Error(`Réponse non JSON (${ct}). Corps: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// --- ROUTES ---
// Recherche paginée via /siret (établissements)
app.get("/api/search", requireAuth, async (req, res) => {
  try {
   const {
  siren, naf, raison_sociale, etat, siege,
  effectifs_ranges = "",    // CSV ex: "1_10,11_20"
  departements    = "",     // CSV ex: "75,92"
  limit, cursor              // (uniquement si la route les utilise)
} = req.query;

const filters = { siren, naf, raison_sociale, etat, siege, effectifs_ranges, departements };


   
    const q = buildSirenQuery(filters) || "";

    const url = new URL(`${INSEE_BASE_URL}/siret`);
url.searchParams.set('date', new Date().toISOString().slice(0,10)); // 👈 OBLIGATOIRE
if (q) url.searchParams.set('q', q);
url.searchParams.set('nombre', String(Math.min(parseInt(limit,10)||50, 100)));
url.searchParams.set('debut', String(parseInt(cursor,10)||0));


    const data = await callSirene(url);
    let etablissements = data.etablissements || data.siret || data.value || [];
    const rangesCsv = String(filters.effectifs_ranges || '');
if (rangesCsv) {
  const EFFECTIFS_CODESETS = {
    "":[], "1_10":["01","02","03","11"], "11_20":["11","12"], "20_30":["12"],
    "31_50":["12"], "51_100":["21"], "101_200":["22"], "200_499":["31","32"],
    "500_999":["41"], "1000p":["42","51","52","53"]
  };
  const need = new Set();
  rangesCsv.split(',').filter(Boolean).forEach(r => (EFFECTIFS_CODESETS[r]||[]).forEach(c => need.add(c)));

  etablissements = etablissements.filter(e => {
    const s = e.uniteLegale || e;
    const code = (s.trancheEffectifsUniteLegale || '').trim();
    return need.size ? need.has(code) : true;
  });
}


    const results = etablissements.map((e) => {
      const s = e.uniteLegale || e;
      return {
        siren: s.siren || e.siren,
        siret: e.siret || null,
        denomination: s.denominationUniteLegale || s.nomUniteLegale || null,
        naf: s.activitePrincipaleUniteLegale || e.activitePrincipaleEtablissement || null,
        adresse: e.adresseEtablissement
          ? `${e.adresseEtablissement.numeroVoieEtablissement || ""} ${e.adresseEtablissement.typeVoieEtablissement || ""} ${e.adresseEtablissement.libelleVoieEtablissement || ""}`.trim()
          : null,
        code_postal: e.adresseEtablissement ? e.adresseEtablissement.codePostalEtablissement : null,
        ville: e.adresseEtablissement ? e.adresseEtablissement.libelleCommuneEtablissement : null,
        effectifs: s.trancheEffectifsUniteLegale || null,
      };
    });

    const nextCursor = results.length === limit ? cursor + limit : null;
    res.json({ count: results.length, results, nextCursor });
  } catch (err) {
    console.error("[/api/search] ", err.message);
    res.status(500).json({ error: "Erreur SIRENE", details: err.message });
  }
  console.log('[search] raw q =', req.query);

});

// Export CSV sur la page courante (jusqu'à 100)
app.get("/api/export", requireAuth, async (req, res) => {
  try {
    const {
  siren, naf, raison_sociale, etat, siege,
  effectifs_ranges = "",    // CSV ex: "1_10,11_20"
  departements    = "",     // CSV ex: "75,92"
  limit, cursor              // (uniquement si la route les utilise)
} = req.query;

const filters = { siren, naf, raison_sociale, etat, siege, effectifs_ranges, departements };


   const url = new URL(`${INSEE_BASE_URL}/siret`);
url.searchParams.set('date', new Date().toISOString().slice(0,10)); // 👈 OBLIGATOIRE
if (q) url.searchParams.set('q', q);
url.searchParams.set('nombre', String(Math.min(parseInt(limit,10)||50, 100)));
url.searchParams.set('debut', String(parseInt(cursor,10)||0));


    const data = await callSirene(url);
    let etablissements = data.etablissements || data.siret || data.value || [];
    const rangesCsv = String(filters.effectifs_ranges || '');
if (rangesCsv) {
  const EFFECTIFS_CODESETS = {
    "":[], "1_10":["01","02","03","11"], "11_20":["11","12"], "20_30":["12"],
    "31_50":["12"], "51_100":["21"], "101_200":["22"], "200_499":["31","32"],
    "500_999":["41"], "1000p":["42","51","52","53"]
  };
  const need = new Set();
  rangesCsv.split(',').filter(Boolean).forEach(r => (EFFECTIFS_CODESETS[r]||[]).forEach(c => need.add(c)));

  etablissements = etablissements.filter(e => {
    const s = e.uniteLegale || e;
    const code = (s.trancheEffectifsUniteLegale || '').trim();
    return need.size ? need.has(code) : true;
  });
}
   
    const results = etablissements.map((e) => {
      const s = e.uniteLegale || e;
      return {
        siren: s.siren || e.siren,
        siret: e.siret || null,
        denomination: s.denominationUniteLegale || s.nomUniteLegale || null,
        naf: s.activitePrincipaleUniteLegale || e.activitePrincipaleEtablissement || null,
        adresse: e.adresseEtablissement
          ? `${e.adresseEtablissement.numeroVoieEtablissement || ""} ${e.adresseEtablissement.typeVoieEtablissement || ""} ${e.adresseEtablissement.libelleVoieEtablissement || ""}`.trim()
          : null,
        code_postal: e.adresseEtablissement ? e.adresseEtablissement.codePostalEtablissement : null,
        ville: e.adresseEtablissement ? e.adresseEtablissement.libelleCommuneEtablissement : null,
        effectifs: s.trancheEffectifsUniteLegale || null,
      };
    });

    const parser = new Json2CsvParser({
      fields: [
        { label: "SIREN", value: "siren" },
        { label: "SIRET", value: "siret" },
        { label: "Dénomination", value: "denomination" },
        { label: "Code NAF", value: "naf" },
        { label: "Adresse", value: "adresse" },
        { label: "Code postal", value: "code_postal" },
        { label: "Ville", value: "ville" },
        { label: "Effectifs", value: "effectifs" },
      ],
      withBOM: true,
    });

    const csv = parser.parse(results);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="export_sirene.csv"');
    res.send(csv);
  } catch (err) {
    console.error("[/api/export] ", err.message);
    res.status(500).json({ error: "Erreur export CSV", details: err.message });
  }
});

// Export Excel (XLSX)
app.get("/api/export-xlsx", requireAuth, async (req, res) => {
  try {
    const {
  siren, naf, raison_sociale, etat, siege,
  effectifs_ranges = "",    // CSV ex: "1_10,11_20"
  departements    = "",     // CSV ex: "75,92"
  limit, cursor              // (uniquement si la route les utilise)
} = req.query;

const filters = { siren, naf, raison_sociale, etat, siege, effectifs_ranges, departements };


    const url = new URL(`${INSEE_BASE_URL}/siret`);
url.searchParams.set('date', new Date().toISOString().slice(0,10)); // 👈 OBLIGATOIRE
if (q) url.searchParams.set('q', q);
url.searchParams.set('nombre', String(Math.min(parseInt(limit,10)||50, 100)));
url.searchParams.set('debut', String(parseInt(cursor,10)||0));


    const data = await callSirene(url);
    let etablissements = data.etablissements || data.siret || data.value || [];
    const rangesCsv = String(filters.effectifs_ranges || '');
if (rangesCsv) {
  const EFFECTIFS_CODESETS = {
    "":[], "1_10":["01","02","03","11"], "11_20":["11","12"], "20_30":["12"],
    "31_50":["12"], "51_100":["21"], "101_200":["22"], "200_499":["31","32"],
    "500_999":["41"], "1000p":["42","51","52","53"]
  };
  const need = new Set();
  rangesCsv.split(',').filter(Boolean).forEach(r => (EFFECTIFS_CODESETS[r]||[]).forEach(c => need.add(c)));

  etablissements = etablissements.filter(e => {
    const s = e.uniteLegale || e;
    const code = (s.trancheEffectifsUniteLegale || '').trim();
    return need.size ? need.has(code) : true;
  });
}
   
    const results = etablissements.map((e) => {
      const s = e.uniteLegale || e;
      return {
        siren: s.siren || e.siren,
        siret: e.siret || null,
        denomination: s.denominationUniteLegale || s.nomUniteLegale || null,
        naf: s.activitePrincipaleUniteLegale || e.activitePrincipaleEtablissement || null,
        adresse: e.adresseEtablissement
          ? `${e.adresseEtablissement.numeroVoieEtablissement || ""} ${e.adresseEtablissement.typeVoieEtablissement || ""} ${e.adresseEtablissement.libelleVoieEtablissement || ""}`.trim()
          : null,
        code_postal: e.adresseEtablissement ? e.adresseEtablissement.codePostalEtablissement : null,
        ville: e.adresseEtablissement ? e.adresseEtablissement.libelleCommuneEtablissement : null,
        effectifs: s.trancheEffectifsUniteLegale || null,
      };
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("SIRENE");
    ws.columns = [
      { header: "SIREN", key: "siren", width: 14 },
      { header: "SIRET", key: "siret", width: 18 },
      { header: "Dénomination", key: "denomination", width: 30 },
      { header: "Code NAF", key: "naf", width: 12 },
      { header: "Adresse", key: "adresse", width: 40 },
      { header: "Code postal", key: "code_postal", width: 12 },
      { header: "Ville", key: "ville", width: 18 },
      { header: "Effectifs", key: "effectifs", width: 12 },
    ];
    ws.addRows(results);

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="export_sirene.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("[/api/export-xlsx] ", err.message);
    res.status(500).json({ error: "Erreur export XLSX", details: err.message });
  }
});
async function lookupLinkedIn({ name, company }) {
  const apiKey = process.env.SERPAPI_KEY;
  const q = name
    ? `site:linkedin.com/in "${name}" "${company||''}"`
    : `site:linkedin.com/in ("gérant" OR "président") "${company||''}"`;
  const url = `https://serpapi.com/search.json?q=${encodeURIComponent(q)}&engine=google&api_key=${apiKey}`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const j = await r.json();
  const first = j.organic_results?.[0]?.link;
  return first || null;
}


// ================= Export enrichi (20 + LinkedIn) =================
app.get('/api/export-enriched', requireAuth, async (req, res) => {
  try {
    // 1) Filtres + limite 20
    const { siren, naf, raison_sociale, min_employes, departement } = req.query;
    const filters = { siren, naf, raison_sociale, min_employes, departement };
    const q = buildSirenQuery(filters) || '';

    // 2) Appel INSEE /siret
   const url = new URL(`${INSEE_BASE_URL}/siret`);
url.searchParams.set('date', new Date().toISOString().slice(0,10)); // 👈 OBLIGATOIRE
if (q) url.searchParams.set('q', q);
url.searchParams.set('nombre', String(Math.min(parseInt(limit,10)||50, 100)));
url.searchParams.set('debut', String(parseInt(cursor,10)||0));

    const data = await callSirene(url);
    let etablissements = data.etablissements || data.siret || data.value || [];
    const rangesCsv = String(filters.effectifs_ranges || '');
if (rangesCsv) {
  const EFFECTIFS_CODESETS = {
    "":[], "1_10":["01","02","03","11"], "11_20":["11","12"], "20_30":["12"],
    "31_50":["12"], "51_100":["21"], "101_200":["22"], "200_499":["31","32"],
    "500_999":["41"], "1000p":["42","51","52","53"]
  };
  const need = new Set();
  rangesCsv.split(',').filter(Boolean).forEach(r => (EFFECTIFS_CODESETS[r]||[]).forEach(c => need.add(c)));

  etablissements = etablissements.filter(e => {
    const s = e.uniteLegale || e;
    const code = (s.trancheEffectifsUniteLegale || '').trim();
    return need.size ? need.has(code) : true;
  });
}

    // 3) Mapping des lignes
    const rows = etablissements.map((e) => {
      const s = e.uniteLegale || e;
      const denomination = s.denominationUniteLegale || s.nomUniteLegale || '';
      const prenom = s.prenom1UniteLegale || '';
      const nom = s.nomUniteLegale || '';
      const gerant_full = [prenom, nom].filter(Boolean).join(' ');
      const ville = e.adresseEtablissement ? e.adresseEtablissement.libelleCommuneEtablissement : '';
      const cp = e.adresseEtablissement ? e.adresseEtablissement.codePostalEtablissement : '';
      return {
        siren: s.siren || e.siren || '',
        siret: e.siret || '',
        denomination,
        naf: s.activitePrincipaleUniteLegale || e.activitePrincipaleEtablissement || '',
        ville,
        code_postal: cp,
        gerant_prenom: prenom,
        gerant_nom: nom,
        gerant_full,
        linkedin_url: '' // rempli si BING_API_KEY présent
      };
    });

    // 4) Enrichissement LinkedIn UNIQUEMENT si BING_API_KEY déclarée
    if (BING_API_KEY) {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const url = await lookupLinkedIn({
          name: r.gerant_full || null,
          company: r.denomination || null
        });
        if (url) rows[i].linkedin_url = url;
        if (i < rows.length - 1) await new Promise(res2 => setTimeout(res2, 800)); // douceur quota
      }
    }

    // 5) Génération CSV
    const parser = new Json2CsvParser({
      fields: [
        { label: 'SIREN', value: 'siren' },
        { label: 'SIRET', value: 'siret' },
        { label: 'Dénomination', value: 'denomination' },
        { label: 'Code NAF', value: 'naf' },
        { label: 'Ville', value: 'ville' },
        { label: 'Code postal', value: 'code_postal' },
        { label: 'Gérant prénom', value: 'gerant_prenom' },
        { label: 'Gérant nom', value: 'gerant_nom' },
        { label: 'LinkedIn', value: 'linkedin_url' }
      ],
      withBOM: true
    });
    const csv = parser.parse(rows);

    // 6) Envoi CSV
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    const pad = (n)=>String(n).padStart(2,'0');
    const d = new Date();
    const name = `export_sirene_enriched_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.csv`;
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(csv);
  } catch (err) {
    console.error('[/api/export-enriched] ', err.message);
    res.status(500).json({ error: 'Erreur export enrichi', details: err.message });
  }
});

// Enrichit les URL LinkedIn pour les lignes affichées
app.post('/api/enrich-now', requireAuth, async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items) return res.status(400).json({ error: 'items manquants' });

    // on renvoie un tableau {index, linkedin_url}
    const enriched = [];
    const hasKey = !!(process.env.SERPAPI_KEY || process.env.BING_API_KEY);

    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const name = [it.gerant_prenom, it.gerant_nom].filter(Boolean).join(' ').trim() || null;
      const company = it.denomination || null;
      let url = null;
      if (hasKey) url = await lookupLinkedInUnified({ name, company });
      enriched.push({ index: i, linkedin_url: url || '' });

      // petit rate-limit sympa quand clé présente
      if (hasKey && i < items.length - 1) await sleep(600);
    }

    res.json({ enriched });
  } catch (e) {
    console.error('[/api/enrich-now]', e.message);
    res.status(500).json({ error: 'Erreur enrichissement', details: e.message });
  }
});

// --- DEMARRAGE ---
app.listen(PORT, () => console.log(`🚀 Serveur ELY SIRENE en ligne sur le port ${PORT}`));
