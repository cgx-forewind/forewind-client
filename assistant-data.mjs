// Only the published replay extracts are accessible through this endpoint.
import { readFile } from "node:fs/promises";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const names = { care: "CARE · Farm A", "care-event40": "CARE · event 40 alerts", kelmarsh: "Kelmarsh",
  penmanshiel: "Penmanshiel", "la-haute-borne": "La Haute Borne" };
const catalog = new Map();
const lifetime = 10 * 60_000;
const pageSize = 8;

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function day(stamp) {
  const iso = stamp.replace(" ", "T");
  return new Date(/(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "Z").toISOString().slice(0, 10);
}
async function load(id) {
  if (!Object.hasOwn(names, id)) fail(400, "unknown_dataset");
  if (catalog.has(id)) return catalog.get(id);
  const event = id === "care-event40";
  const path = event ? "care/event40.json" : `training/metrics/${id}.json`;
  const bytes = await readFile(new URL("./dist/" + path, import.meta.url));
  const data = JSON.parse(bytes);
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
  const turbines = event ? { "10": { columns: ["time_stamp","heat_above_ambient_c","threshold_c","case_id"], rows: data.rows } } : data.turbines;
  const series = {};
  for (const [key, group] of Object.entries(turbines)) {
    const index = group.columns.indexOf(event ? "time_stamp" : data.timeColumn);
    if (index < 0) throw new Error("Missing archive time column");
    const rows = new Map();
    for (const row of [...group.rows, ...(group.trainingRows ?? [])]) rows.set(row[index], row);
    series[key] = { columns: group.columns, rows: [...rows].map(([stamp,row]) => ({day:day(stamp), stamp, row}))
      .sort((a,b) => a.stamp.localeCompare(b.stamp)) };
  }
  const entry = { id, name:names[id], version, series, clock:id.startsWith("care") ? "CARE anonymized dataset clock" : "UTC" };
  catalog.set(id,entry);
  return entry;
}
export async function datasets() {
  return Promise.all(Object.keys(names).map(async id => {
    const {name,version,series,clock} = await load(id);
    return { id,name,version,clock,turbines:Object.entries(series).map(([id,s]) => ({
      id,from:s.rows[0].day,to:s.rows.at(-1).day })) };
  }));
}
function validDay(s) {
  return typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && day(s+"T00:00:00")===s;
}
function sign(encoded) {
  const secret = process.env.MIRA_TOKEN;
  if (!secret) fail(503,"hub_unconfigured");
  return createHmac("sha256",secret).update("forewind/readings/v1:"+encoded).digest("base64url");
}
export async function assistantJob(id, args) {
  const {dataset,version,turbines,from,to,question,issued_at} = args;
  const d = await load(dataset);
  if (version !== d.version) fail(409,"dataset_version_changed");
  if (!Array.isArray(turbines) || !turbines.length || turbines.length>Object.keys(d.series).length ||
      turbines.some(t=>typeof t!=="string" || !Object.hasOwn(d.series,t)) || new Set(turbines).size!==turbines.length ||
      !validDay(from) || !validDay(to) || from>to || typeof question!=="string" || !question.trim() || question.length>2000)
    fail(400,"invalid_data_selection");
  const days=turbines.flatMap(t=>[d.series[t].rows[0].day,d.series[t].rows.at(-1).day]).sort();
  if (from<days[0] || to>days.at(-1)) fail(400,"outside_archive");
  if (!Number.isSafeInteger(issued_at) || issued_at>Date.now()+30_000 || issued_at+lifetime<=Date.now()) fail(400,"question_expired");
  const grant={id,dataset,version,turbines:[...turbines].sort(),from,to,expires:issued_at+lifetime};
  const encoded=Buffer.from(JSON.stringify(grant)).toString("base64url");
  const base=new URL(process.env.WINDAPP_PUBLIC_ORIGIN || "https://forewind.codegeex.dev");
  if (base.protocol!=="https:" && !(base.protocol==="http:" && ["localhost","127.0.0.1"].includes(base.hostname))) fail(503,"invalid_public_origin");
  const url=new URL("/api/assistant/readings",base.origin);
  url.search=new URLSearchParams({turbines:grant.turbines.join(","),from,to,ticket:encoded+"."+sign(encoded)});
  return {question:question.trim(),dataset,version,turbines:grant.turbines,from,to,clock:d.clock,data_url:url.href,
    instructions:"Read the supplied URL. You can narrow from/to (inclusive days) or turbines within the selection. Follow next_offset for more rows. Cite the source timestamp, dataset and turbine. Report missing coverage."};
}
export async function readings(params) {
  const ticket=params.get("ticket") || "";
  const [encoded,signature,...rest]=ticket.split(".");
  if (rest.length || !encoded || !signature) fail(403,"invalid_ticket");
  const expected=Buffer.from(sign(encoded)), actual=Buffer.from(signature);
  if (expected.length!==actual.length || !timingSafeEqual(expected,actual)) fail(403,"invalid_ticket");
  const g=JSON.parse(Buffer.from(encoded,"base64url").toString());
  if (Date.now()>=g.expires) fail(410,"expired_ticket");
  const ids=(params.get("turbines") || "").split(","), from=params.get("from"), to=params.get("to");
  if (!validDay(from)||!validDay(to)||from>to||from<g.from||to>g.to||ids.some(t=>!g.turbines.includes(t))||new Set(ids).size!==ids.length)
    fail(403,"outside_selection");
  const d=await load(g.dataset);
  if (d.version!==g.version) fail(409,"dataset_version_changed");
  const offset=Number(params.get("offset") || 0);
  if (!Number.isSafeInteger(offset)||offset<0) fail(400,"invalid_offset");
  const matched=ids.flatMap(t=>d.series[t].rows.filter(r=>r.day>=from&&r.day<=to).map(r=>({turbine:t,timestamp:r.stamp,values:r.row})));
  return {dataset:g.dataset,version:d.version,clock:d.clock,from,to,turbines:ids,
    coverage:"Published sample rows only; gaps are possible.",columns:Object.fromEntries(ids.map(t=>[t,d.series[t].columns])),
    matched_rows:matched.length,next_offset:offset+pageSize<matched.length?offset+pageSize:null,rows:matched.slice(offset,offset+pageSize)};
}
