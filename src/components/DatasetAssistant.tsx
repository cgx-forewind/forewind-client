import { useEffect, useRef, useState } from "react";
import { ForceAiEvaluation } from "./ForceAiEvaluation";
import { useStore } from "@/store/useStore";
import { Database, Send } from "lucide-react";
import { useReplay } from "./SignalReplay";
import { Button } from "@/components/ui/button";

type Archive = { id:string; name:string; version:string; clock:string; turbines:{id:string;from:string;to:string}[] };
type Turn = { id:string; question:string; scope:string; answer:string; pending:boolean };
type Check = () => Promise<{status:string;text?:string}>;
const de = navigator.language.startsWith("de");
const tr = (english:string, german:string) => de ? german : english;

export default function DatasetAssistant({ embedded = false }: { embedded?: boolean }) {
  const forceAi = useStore(s => s.forceAi);
  const track = useReplay(s=>s.track);
  const [source, currentTurbine] = track.key.split(":");
  const [archives,setArchives] = useState<Archive[]>([]);
  const [dataset,setDataset] = useState("");
  const [ids,setIds] = useState<string[]>([]);
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [question,setQuestion] = useState("");
  const [turns,setTurns] = useState<Turn[]>([]);
  const [loadError,setLoadError] = useState(false);
  const checks = useRef(new Map<string,Check>());
  const inFlight = useRef(new Set<string>());
  const archive=archives.find(a=>a.id===dataset);
  const days=archive?.turbines.filter(t=>ids.includes(t.id)).flatMap(t=>[t.from,t.to]).sort() ?? [];
  const valid=ids.length>0 && !!from && !!to && from<=to && from>=days[0] && to<=days[days.length-1];

  function choose(a:Archive, preferred?:string, initialDays?:string[]) {
    const t=a.turbines.find(t=>t.id===preferred) ?? a.turbines[0];
    const start=initialDays?.[0], end=initialDays?.[1];
    const matches=start && end && start>=t.from && end<=t.to && start<=end;
    setDataset(a.id);setIds([t.id]);setFrom(matches ? start : t.from);setTo(matches ? end : t.to);
  }
  useEffect(()=>{
    const controller=new AbortController();
    setLoadError(false);
    fetch("/api/assistant/datasets",{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw new Error();
      const data:Archive[]=await r.json();
      if(controller.signal.aborted) return;
      const current=data.find(a=>a.id===source);
      const dayOf=(s:string)=>new Date(/(Z|[+-]\d\d:\d\d)$/.test(s) ? s : s.replace(" ","T")+"Z").toISOString().slice(0,10);
      setArchives(data);choose(current ?? data[0],currentTurbine,current && track.stamps.length ?
        [dayOf(track.stamps[0]),dayOf(track.stamps[track.stamps.length-1])] : undefined);
    }).catch(()=>{if(!controller.signal.aborted)setLoadError(true);});
    return ()=>controller.abort();
  },[source,currentTurbine,track.key,track.stamps]);
  async function poll(id:string) {
    const run=checks.current.get(id);
    if(!run || inFlight.current.has(id)) return;
    inFlight.current.add(id);
    const update=(answer:string,pending:boolean)=>setTurns(prev=>prev.map(t=>t.id===id?{...t,answer,pending}:t));
    update(tr("Waiting for worker…","Warte auf den Worker …"),true);
    try {
      const job=await run();
      checks.current.delete(id);
      update(job.status==="done" && job.text ? job.text : tr("Job failed.","Auftrag fehlgeschlagen."),false);
    } catch {
      update(tr("No answer received yet.","Noch keine Antwort eingegangen."),false);
    } finally { inFlight.current.delete(id); }
  }
  async function ask() {
    if(!valid || !archive || !question.trim()) return;
    const args={question:question.trim(),dataset,version:archive.version,turbines:[...ids],from,to,issued_at:Date.now()};
    const id=crypto.randomUUID();
    setTurns(prev=>[...prev,{id,question:args.question,scope:[archive.name,ids.join(", "),from+" – "+to,archive.clock, ...(forceAi ? [tr("AI agent requested","KI-Agent angefordert")] : [])].join(" · "),answer:"…",pending:true}]);
    setQuestion("");
    try {
      const path="/explain-alert.js";
      const client=await import(/* @vite-ignore */ path);
      checks.current.set(id,client.createAlertExplanation(args,forceAi ? "wind_question_ai" : "wind_question"));
      await poll(id);
    } catch {
      setTurns(prev=>prev.map(t=>t.id===id?{...t,pending:false,answer:tr("Could not load client.","Client konnte nicht geladen werden.")}:t));
    }
  }
  return <section className="space-y-3 p-3 text-sm">
    <h2 className="flex items-center gap-2 font-semibold"><Database size={16}/>{tr("Ask about recorded data","Messdaten befragen")}</h2>
    {!embedded && <ForceAiEvaluation />}
    {loadError ? <p role="alert">{tr("Archive service unavailable.","Archivdienst nicht erreichbar.")}</p> : !archive ? <p>{tr("Loading datasets…","Lade Datensätze …")}</p> : <>
      <label className="block">{tr("Dataset","Datensatz")} <select className="rounded border p-1" value={dataset} onChange={e=>choose(archives.find(a=>a.id===e.target.value)!)}>
        {archives.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <fieldset><legend>{tr("Turbines","Turbinen")}</legend><div className="flex flex-wrap gap-3">{archive.turbines.map(t=><label key={t.id}>
        <input type="checkbox" checked={ids.includes(t.id)} onChange={e=>{
          const next=e.target.checked?[...ids,t.id]:ids.filter(v=>v!==t.id);
          setIds(next);
          const ranges=archive.turbines.filter(x=>next.includes(x.id)).flatMap(x=>[x.from,x.to]).sort();
          if(ranges.length && (from<ranges[0] || to>ranges[ranges.length-1] || !ids.length)){
            setFrom(ranges[0]);setTo(ranges[ranges.length-1]);
          }
        }}/> {t.id}</label>)}</div></fieldset>
      <div className="flex flex-wrap gap-3">
        <label>{tr("From","Von")} <input type="date" className="rounded border p-1" min={days[0]} max={days.at(-1)} value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label>{tr("Through","Bis einschließlich")} <input type="date" className="rounded border p-1" min={days[0]} max={days.at(-1)} value={to} onChange={e=>setTo(e.target.value)}/></label>
      </div>
      <p className="text-xs text-muted">{archive.clock} · {tr("Available sample","Verfügbare Stichprobe")} {days[0]} – {days.at(-1)}</p>
      <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void ask();}}>
        <input className="min-w-0 flex-1 rounded border p-2" aria-label={tr("Dataset question","Frage zum Datensatz")} value={question} maxLength={2000} onChange={e=>setQuestion(e.target.value)} placeholder={tr("Ask about these readings…","Frage zu diesen Messwerten …")}/>
        <Button type="submit" size="icon" title={tr("Send selection and question","Auswahl und Frage senden")} aria-label={tr("Send dataset question","Datenfrage senden")} disabled={!valid || !question.trim()}><Send size={16}/></Button>
      </form></>}
    <div role="log" aria-live="polite">{turns.map(t=><article key={t.id} className="my-2 space-y-1 rounded border p-3">
      <p className="text-xs text-muted">{t.scope}</p><strong>{t.question}</strong><p className="whitespace-pre-wrap">{t.answer}</p>
      {!t.pending && checks.current.has(t.id) && <button className="underline" onClick={()=>void poll(t.id)}>{tr("Check same job","Denselben Auftrag prüfen")}</button>}
    </article>)}</div>
  </section>;
}
