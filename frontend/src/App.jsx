// ---------- TOP IMPORTS ----------
import React, { useState, useEffect } from "react";
import nafData from "./nafData.json";
import geo from "./geoData.json";
const REGIONS = geo.regions || [];
const DEPARTEMENTS = geo.departements || [];

// ---------- NAF data & filter (hors composant) ----------
const NAF_DATA = Array.isArray(nafData) ? nafData : [];
const filterNaf = (q) => {
  if (!q) return NAF_DATA;
  const s = q.toLowerCase();
  return NAF_DATA.filter(n =>
    String(n.code).toLowerCase().includes(s) ||
    String(n.label).toLowerCase().includes(s)
  );
};

// ---------- Listes filtres ----------
const DEPT_OPTIONS = [
  { id: "", label: "— Toute la France —" },
  { id: "75", label: "75 — Paris" },
  { id: "92", label: "92 — Hauts-de-Seine" },
  { id: "93", label: "93 — Seine-Saint-Denis" },
  { id: "94", label: "94 — Val-de-Marne" },
  { id: "69", label: "69 — Rhône" },
  { id: "13", label: "13 — Bouches-du-Rhône" },
  { id: "31", label: "31 — Haute-Garonne" },
  { id: "33", label: "33 — Gironde" },
  { id: "59", label: "59 — Nord" },
  { id: "2A", label: "2A — Corse-du-Sud" },
  { id: "2B", label: "2B — Haute-Corse" },
  { id: "974", label: "974 — La Réunion" },
  { id: "971", label: "971 — Guadeloupe" },
];

const ETAT_OPTIONS = [
  { id: "", label: "— Tous états —" },
  { id: "A", label: "Actif (A)" },
  { id: "F", label: "Fermé (F)" },
];

const SIEGE_OPTIONS = [
  { id: "", label: "— Siège ou secondaire —" },
  { id: "true",  label: "Siège uniquement" },
  { id: "false", label: "Établissements secondaires" },
];

const EFFECTIFS_OPTIONS = [
  { id: "",       label: "— Tous effectifs —" },
  { id: "1_10",   label: "1 à 10" },
  { id: "11_20",  label: "11 à 20" },
  { id: "20_30",  label: "20 à 30" },
  { id: "31_50",  label: "31 à 50" },
  { id: "51_100", label: "51 à 100" },
  { id: "101_200",label: "101 à 200" },
  { id: "200_499",label: "200 à 499" },
  { id: "500_999",label: "500 à 999" },
  { id: "1000p",  label: "1000 et +" },
];

// Petit composant Field
function Field({ label, children }) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  );
}
function CheckboxRow({ id, checked, onChange, label }) {
  return (
    <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", color:"#0f172a" }}>
      <input type="checkbox" checked={checked} onChange={(e)=>onChange(id, e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}


/**
 * Dropdown combiné Régions + Départements
 * props:
 * - regions: [{id,label,deps:[]}]
 * - departements: [{id,label}]
 * - selectedRegions: string[]
 * - selectedDeps: string[]
 * - onChangeRegions(newIds: string[])
 * - onChangeDeps(newIds: string[])
 * - syncDepsOnRegion: boolean (si true, cocher/décocher une région coche/décoche ses deps)
 */
function RegionDeptDropdown({
  regions, departements,
  selectedRegions, selectedDeps,
  onChangeRegions, onChangeDeps,
  syncDepsOnRegion = true
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");

  // filtrage simple commun
  const regList = regions.filter(r => (r.label + " " + r.id).toLowerCase().includes(q.toLowerCase()));
  const depList = departements.filter(d => (d.label + " " + d.id).toLowerCase().includes(q.toLowerCase()));

  // helpers
  const uniq = (arr) => Array.from(new Set(arr));
  const addMany = (base, ids) => uniq([...(base||[]), ...ids]);
  const removeMany = (base, ids) => (base||[]).filter(x => !new Set(ids).has(x));

  function toggleRegion(id, on) {
    const r = regions.find(x => x.id === id);
    const newRegs = on ? addMany(selectedRegions, [id]) : (selectedRegions||[]).filter(x => x !== id);
    onChangeRegions(newRegs);

    if (syncDepsOnRegion && r?.deps?.length) {
      const depIds = r.deps;
      const newDeps = on ? addMany(selectedDeps, depIds) : removeMany(selectedDeps, depIds);
      onChangeDeps(newDeps);
    }
  }

  function toggleDept(id, on) {
    const newDeps = on ? addMany(selectedDeps, [id]) : (selectedDeps||[]).filter(x => x !== id);
    onChangeDeps(newDeps);
  }

  function selectAllRegions(list) { 
    const ids = list.map(r => r.id);
    onChangeRegions(uniq(ids));
    if (syncDepsOnRegion) {
      const all = uniq(list.flatMap(r => r.deps || []));
      onChangeDeps(uniq([...(selectedDeps||[]), ...all]));
    }
  }
  function clearRegions() { onChangeRegions([]); if (syncDepsOnRegion) onChangeDeps(selectedDeps || []); }

  function selectAllDeps(list)  { onChangeDeps(uniq([...(selectedDeps||[]), ...list.map(d => d.id)])); }
  function clearDeps()          { onChangeDeps([]); }

  return (
    <div style={{ position:"relative" }}>
     <button
  type="button"
  onClick={()=>setOpen(o=>!o)}
  style={{
    padding:"8px 12px",
    border:"1px solid #cbd5e1",
    borderRadius:8,
    background:"#ffffff",
    color:"#0f172a",
    cursor:"pointer"
  }}
>
  Régions & Départements {selectedRegions?.length || selectedDeps?.length ? `(${(selectedRegions?.length||0)+(selectedDeps?.length||0)})` : ""}
</button>

      {open && (
        <div style={{
  position:"absolute", zIndex:20, top:"110%", left:0,
  width:620, maxHeight:420, overflow:"auto",
  background:"#ffffff",               // 👈 fond blanc
  color:"#0f172a",                    // 👈 texte foncé
  border:"1px solid #e5e7eb",
  borderRadius:12, padding:12,
  boxShadow:"0 8px 24px rgba(0,0,0,.08)"
}}>
<input
  placeholder="Rechercher région ou département"
  value={q}
  onChange={(e)=>setQ(e.target.value)}
  style={{ flex:1, background:"#ffffff", color:"#0f172a", border:"1px solid #cbd5e1", borderRadius:6, padding:"6px 8px" }}
/>

          <div style={{ display:"flex", gap:8, marginBottom:10 }}>
            <input
              placeholder="Rechercher région ou département"
              value={q} onChange={(e)=>setQ(e.target.value)}
              style={{ flex:1 }}
            />
            <button type="button" onClick={()=>{ setQ(""); }}>Effacer</button>
          </div>

          <div style={{ display:"grid", gap:16, gridTemplateColumns:"1fr 1fr" }}>
            {/* COLONNE GAUCHE : RÉGIONS */}
            <div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
                <strong>Régions</strong>
                <span style={{ display:"flex", gap:8 }}>
                  <button type="button" onClick={()=>selectAllRegions(regList)}>Tout</button>
                  <button type="button" onClick={clearRegions}>Aucun</button>
                </span>
              </div>
              <div style={{ display:"grid", gap:6 }}>
                {regList.map(r => (
                  <CheckboxRow
                    key={r.id}
                    id={r.id}
                    checked={(selectedRegions||[]).includes(r.id)}
                    onChange={toggleRegion}
                    label={r.label}
                  />
                ))}
              </div>
            </div>

            {/* COLONNE DROITE : DÉPARTEMENTS */}
            <div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
                <strong>Départements</strong>
                <span style={{ display:"flex", gap:8 }}>
                  <button type="button" onClick={()=>selectAllDeps(depList)}>Tout</button>
                  <button type="button" onClick={clearDeps}>Aucun</button>
                </span>
              </div>
              <div style={{ display:"grid", gap:6, gridTemplateColumns:"repeat(2, minmax(0,1fr))" }}>
                {depList.map(d => (
                  <CheckboxRow
                    key={d.id}
                    id={d.id}
                    checked={(selectedDeps||[]).includes(d.id)}
                    onChange={toggleDept}
                    label={d.label}
                  />
                ))}
              </div>
            </div>
          </div>

          <div style={{ marginTop:10, textAlign:"right" }}>
            <button type="button" onClick={()=>setOpen(false)}>Fermer</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- COMPOSANT ----------
export default function App() {
  const API = import.meta.env.VITE_API_URL || "http://localhost:4000";

  // Auth & UI
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [role, setRole]   = useState(localStorage.getItem("role") || "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
// --- Checkbox de base
function Check({ id, checked, onChange, label }) {
  return (
    <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer" }}>
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={(e)=>onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

// --- Groupe de checkboxes générique
// props: options = [{id,label}], selected = array, onChange(newArray)
//        cols (nb colonnes, ex 2), searchable (bool), title (string)
function CheckboxGroup({ options, selected, onChange, cols=1, searchable=false, title="" }) {
  const [q, setQ] = React.useState("");
  const list = !searchable ? options :
    options.filter(o => (o.label + " " + o.id).toLowerCase().includes(q.toLowerCase()));

  function toggle(id, on) {
    if (on) onChange([...new Set([...(selected||[]), id])]);
    else onChange((selected||[]).filter(x => x !== id));
  }

  function all(ids)  { onChange(Array.from(new Set([...(selected||[]), ...ids]))); }
  function none()    { onChange([]); }

  const gridStyle = { display:"grid", gap:8, gridTemplateColumns:`repeat(${cols}, minmax(0,1fr))` };

  return (
    <div style={{ border:"1px solid #e5e7eb", borderRadius:8, padding:10 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
        <strong>{title}</strong>
        <div style={{ display:"flex", gap:8 }}>
          <button type="button" onClick={()=>all(list.map(o=>o.id))}>Tout</button>
          <button type="button" onClick={none}>Aucun</button>
        </div>
      </div>
      {searchable && (
        <input
          placeholder="Rechercher…"
          value={q}
          onChange={(e)=>setQ(e.target.value)}
          style={{ width:"100%", marginBottom:8 }}
        />
      )}
      <div style={gridStyle}>
        {list.map(o => (
          <Check
            key={o.id}
            id={`ck-${title}-${o.id}`}
            checked={(selected||[]).includes(o.id)}
            onChange={(on)=>toggle(o.id, on)}
            label={`${o.label}`}
          />
        ))}
      </div>
    </div>
  );
}

  // Filtres
  const [filters, setFilters] = useState({
    siren: "",
    naf: "",
    raison_sociale: "",
    effectifs_ranges: [],   // multi
    departements: [],       // multi
    regions: [],            // multi
    etat: "",
    siege: "",
  });
  const [nafQuery, setNafQuery] = useState("");

  // Résultats & état
  const [limit, setLimit] = useState(50);
  const [cursor, setCursor] = useState(0);
  const [serverPage, setServerPage] = useState(1);
  const [nextCursor, setNextCursor] = useState(null);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    console.log("NAF loaded:", NAF_DATA.length);
  }, []);

  // ---------- Auth ----------
  async function login(e) {
    e && e.preventDefault();
    setError("");
    setMsg("");
    try {
      const resp = await fetch(`${API}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Erreur login");
      localStorage.setItem("token", json.token);
      localStorage.setItem("role", json.role || "");
      setToken(json.token);
      setRole(json.role || "");
      setMsg("Connexion réussie.");
    } catch (e) {
      setError(e.message);
    }
  }
  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    setToken("");
    setRole("");
    setResults([]);
    setCursor(0);
    setServerPage(1);
    setNextCursor(null);
  }

  // ---------- Requêtes ----------
  async function fetchPage(next = false, prev = false) {
  setLoading(true);
  setError("");
  setMsg("");
  try {
    // -- calcul du nouveau cursor
    let newCursor = cursor;
    if (next && nextCursor != null) newCursor = nextCursor;
    if (prev) newCursor = Math.max(0, cursor - limit);

    // -- ① Étendre les régions en départements (union)
    const depSet = new Set(filters.departements || []);
    for (const r of REGIONS) {
      if ((filters.regions || []).includes(r.id)) {
        (r.deps || []).forEach(d => depSet.add(d));
      }
    }
    const depList = Array.from(depSet);

    // -- ② Construire le payload (listes → CSV)
    const payload = {
      ...filters,
      effectifs_ranges: (filters.effectifs_ranges || []).join(","), // multi -> CSV
      departements: depList.join(","),                              // multi -> CSV
      limit: String(limit),
      cursor: String(newCursor),
    };

    // -- ③ Appel API avec payload encodé
    const qs = new URLSearchParams(payload).toString();
console.log('[payload]', payload);   // 👈 ici, dans le code
const resp = await fetch(`${API}/api/search?${qs}`, {
  headers: { Authorization: `Bearer ${token}` },
});
    const json = await resp.json();
    if (!resp.ok) throw new Error(json.error || "Erreur recherche");

    // -- ④ MàJ UI
    setResults(json.results || []);
    setNextCursor(json.nextCursor);
    setCursor(newCursor);
    setServerPage(prev ? Math.max(1, serverPage - 1) : next ? serverPage + 1 : serverPage);
    if (!json.results || json.results.length === 0) setMsg("Aucun résultat.");
  } catch (e) {
    setError(e.message);
  } finally {
    setLoading(false);
  }
}


  async function handleSearch(e) {
    e && e.preventDefault();
    setCursor(0);
    setServerPage(1);
    await fetchPage(false, false);
  }
// ---- helpers pour noms de fichiers
function tsName(ext) {
  const d=new Date(), pad=n=>String(n).padStart(2,'0');
  return `export_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.${ext}`;
}

// ---- export CSV
async function exportCSV() {
  try {
    // -- ① Étendre les régions en départements
    const depSet = new Set(filters.departements || []);
    for (const r of REGIONS) {
      if ((filters.regions || []).includes(r.id)) {
        (r.deps || []).forEach(d => depSet.add(d));
      }
    }
    const depList = Array.from(depSet);

    // -- ② Payload (listes → CSV)
    const payload = {
      ...filters,
      effectifs_ranges: (filters.effectifs_ranges || []).join(","), // multi
      departements: depList.join(","),                              // multi
      limit: String(limit),
    };

    // -- ③ Appel
    const qs = new URLSearchParams(payload).toString();
    const resp = await fetch(`${API}/api/export?${qs}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const j = !resp.ok ? await resp.json().catch(()=>({})) : null;
    if (!resp.ok) throw new Error(j?.error || 'Export CSV échoué');

    // -- ④ Téléchargement
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=tsName('csv');
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setMsg('Export CSV téléchargé.');
  } catch(e){ setError(e.message); }
}


// ---- export XLSX
async function exportXLSX() {
  try {
    // -- ① Étendre les régions en départements
    const depSet = new Set(filters.departements || []);
    for (const r of REGIONS) {
      if ((filters.regions || []).includes(r.id)) {
        (r.deps || []).forEach(d => depSet.add(d));
      }
    }
    const depList = Array.from(depSet);

    // -- ② Payload (listes → CSV)
    const payload = {
      ...filters,
      effectifs_ranges: (filters.effectifs_ranges || []).join(","),
      departements: depList.join(","),
      limit: String(limit),
    };

    // -- ③ Appel
    const qs = new URLSearchParams(payload).toString();
    const resp = await fetch(`${API}/api/export-xlsx?${qs}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const j = !resp.ok ? await resp.json().catch(()=>({})) : null;
    if (!resp.ok) throw new Error(j?.error || 'Export XLSX échoué');

    // -- ④ Téléchargement
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=tsName('xlsx');
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setMsg('Export XLSX téléchargé.');
  } catch(e){ setError(e.message); }
}


// ---- export 20 + LinkedIn (CSV)
async function exportEnriched() {
  try {
    // -- ① Étendre les régions en départements
    const depSet = new Set(filters.departements || []);
    for (const r of REGIONS) {
      if ((filters.regions || []).includes(r.id)) {
        (r.deps || []).forEach(d => depSet.add(d));
      }
    }
    const depList = Array.from(depSet);

    // -- ② Payload (listes → CSV)
    const payload = {
      ...filters,
      effectifs_ranges: (filters.effectifs_ranges || []).join(","),
      departements: depList.join(","),
      // pas de limit ici → la route export-enriched fixe 20 côté back
    };

    // -- ③ Appel
    const qs = new URLSearchParams(payload).toString();
    const resp = await fetch(`${API}/api/export-enriched?${qs}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const j = !resp.ok ? await resp.json().catch(()=>({})) : null;
    if (!resp.ok) throw new Error(j?.error || 'Export enrichi échoué');

    // -- ④ Téléchargement
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=tsName('csv');
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setMsg('Export enrichi téléchargé.');
  } catch(e){ setError(e.message); }
}


// ---- enrichir le tableau (LinkedIn inline)
const [enriching, setEnriching] = useState(false);
async function enrichNow() {
  try {
    setEnriching(true); setError(''); setMsg('');
    const body = {
      items: results.map(r => ({
        denomination: r.denomination || '',
        gerant_prenom: r.gerant_prenom || '',
        gerant_nom: r.gerant_nom || '',
        ville: r.ville || '',
        code_postal: r.code_postal || ''
      }))
    };
    const resp = await fetch(`${API}/api/enrich-now`, {
      method:'POST',
      headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
      body: JSON.stringify(body)
    });
    const j = await resp.json();
    if (!resp.ok) throw new Error(j.error || 'Enrichissement échoué');

    const byIndex = new Map((j.enriched||[]).map(e=>[e.index, e.linkedin_url]));
    setResults(prev => prev.map((r,i)=>({ ...r, linkedin_url: byIndex.get(i) || r.linkedin_url || '' })));
    setMsg('Enrichissement terminé.');
  } catch(e){ setError(e.message); }
  finally { setEnriching(false); }
}

  // ---------- UI ----------
  if (!token) {
    return (
      <div style={{ maxWidth: 420, margin: "40px auto", padding: 16 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 12 }}>Connexion</h1>
        <form onSubmit={login} style={{ display: "grid", gap: 12 }}>
          <Field label="Email">
            <input value={email} onChange={(e)=>setEmail(e.target.value)} placeholder="admin@elly.energy" />
          </Field>
          <Field label="Mot de passe">
            <input type="password" value={password} onChange={(e)=>setPassword(e.target.value)} placeholder="********" />
          </Field>
          <button style={{ padding: "10px 14px", background: "#0f172a", color: "white", borderRadius: 8 }}>
            Se connecter
          </button>
          {error && <div style={{ color: "#b91c1c" }}>Erreur : {error}</div>}
          {msg && <div style={{ color: "#065f46" }}>{msg}</div>}
        </form>
      </div>
    );
  }

  const canPrev = serverPage > 1;
  const canNext = nextCursor != null;

  return (
    <div style={{ maxWidth: 1100, margin: "24px auto", padding: 16, display: "grid", gap: 16 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>Recherche SIRENE / Entreprises</h1>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 12, opacity: 0.7 }}>{role ? `Rôle: ${role}` : ""}</span>
          <button className="text-sm underline" onClick={logout}>Se déconnecter</button>
        </div>
      </header>

      <form onSubmit={handleSearch} style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(3, 1fr)" }}>
        <Field label="SIREN">
          <input value={filters.siren} onChange={e=>setFilters({...filters, siren:e.target.value})} />
        </Field>

        {/* NAF : recherche + liste */}
        <Field label="Code NAF (recherche)">
          <input
            placeholder="ex: électricité, restauration, plomberie…"
            value={nafQuery}
            onChange={(e)=>setNafQuery(e.target.value)}
            style={{ marginBottom: 6 }}
          />
          <select
            value={filters.naf}
            onChange={(e)=>setFilters({...filters, naf:e.target.value})}
            size={8}
            style={{ width: "100%" }}
          >
            <option value="">— Tous secteurs —</option>
            {filterNaf(nafQuery).map(opt => (
              <option key={opt.code} value={opt.code}>
                {opt.code} — {opt.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Raison sociale">
          <input value={filters.raison_sociale} onChange={e=>setFilters({...filters, raison_sociale:e.target.value})} />
        </Field>

       <Field label="Nombre d’employés (multi)">
  <CheckboxGroup
    title="Tranches d’effectifs"
    options={EFFECTIFS_OPTIONS.filter(x=>x.id!=="")} // on cache "tous"
    selected={filters.effectifs_ranges}
    onChange={(vals)=>setFilters({...filters, effectifs_ranges: vals})}
    cols={2}
  />
</Field>



    <Field label="Zones (régions & départements)">
  <RegionDeptDropdown
    regions={REGIONS}
    departements={DEPARTEMENTS}
    selectedRegions={filters.regions}
    selectedDeps={filters.departements}
    onChangeRegions={(vals)=>setFilters({...filters, regions: vals})}
    onChangeDeps={(vals)=>setFilters({...filters, departements: vals})}
    syncDepsOnRegion={true}   // coche/décoche aussi les deps de la région
  />
</Field>




        <Field label="État établissement">
          <select
            value={filters.etat}
            onChange={(e)=>setFilters({...filters, etat:e.target.value})}
          >
            {ETAT_OPTIONS.map(opt => (
              <option key={opt.id||"all"} value={opt.id}>{opt.label}</option>
            ))}
          </select>
        </Field>

        <Field label="Type d’établissement">
          <select
            value={filters.siege}
            onChange={(e)=>setFilters({...filters, siege:e.target.value})}
          >
            {SIEGE_OPTIONS.map(opt => (
              <option key={opt.id||"all"} value={opt.id}>{opt.label}</option>
            ))}
          </select>
        </Field>

        <Field label="Taille page (serveur)">
          <select value={limit} onChange={e=>setLimit(Number(e.target.value))}>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </Field>
<div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, flexWrap: "wrap" }}>
  <button type="submit" disabled={loading} style={{ padding: "10px 14px", background: "#0f172a", color: "white", borderRadius: 8 }}>
    {loading ? "Recherche..." : "Lancer la recherche"}
  </button>
  <button type="button" onClick={exportCSV}  style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #cbd5e1" }}>
    Exporter CSV
  </button>
  <button type="button" onClick={exportXLSX} style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #cbd5e1" }}>
    Export Excel (XLSX)
  </button>
  <button type="button" onClick={exportEnriched} style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #cbd5e1" }}>
    Exporter 20 + LinkedIn (CSV)
  </button>
  <button type="button" disabled={enriching || loading || results.length===0} onClick={enrichNow}
          style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #cbd5e1" }}>
    {enriching ? "Enrichissement..." : "Enrichir maintenant"}
  </button>
</div>

</form>   {/*  👈 AJOUTE CETTE LIGNE ICI  */}

<div style={{ display: "flex", alignItems: "center", gap: 8 }}>
  ...
</div>

{error && <div style={{ color: "#b91c1c" }}>Erreur : {error}</div>}
{msg && <div style={{ color: "#065f46" }}>{msg}</div>}


<div style={{ overflowX: "auto" }}>
  <table>...</table>
</div>

      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button disabled={!canPrev || loading} onClick={()=>fetchPage(false, true)}>◀︎ Précédent</button>
        <span>Page {serverPage}</span>
        <button disabled={!canNext || loading} onClick={()=>fetchPage(true, false)}>Suivant ▶︎</button>
      </div>

      {error && <div style={{ color: "#b91c1c" }}>Erreur : {error}</div>}
      {msg && <div style={{ color: "#065f46" }}>{msg}</div>}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>SIREN</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>Dénomination</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>NAF</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>Effectifs</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>Ville (CP)</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>Gérant</th>
              <th style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb" }}>LinkedIn</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r, i) => {
              const gerantFull = [r.gerant_prenom, r.gerant_nom].filter(Boolean).join(' ');
              return (
                <tr key={i}>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{r.siren}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{r.denomination}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{r.naf}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{r.effectifs}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{r.ville}{r.code_postal ? ` (${r.code_postal})` : ""}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>{gerantFull || "—"}</td>
                  <td style={{ borderBottom: "1px solid #f1f5f9" }}>
                    {r.linkedin_url ? <a href={r.linkedin_url} target="_blank" rel="noreferrer">
                      {gerantFull || "LinkedIn"}
                    </a> : "—"}
                  </td>
                </tr>
              );
            })}
            {results.length === 0 && (
              <tr><td colSpan={7} style={{ padding: 12, opacity: 0.7 }}>Aucun résultat pour l’instant.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
