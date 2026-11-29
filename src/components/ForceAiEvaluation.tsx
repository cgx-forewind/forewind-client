import { useStore } from "@/store/useStore";

export function ForceAiEvaluation() {
  const checked = useStore(s => s.forceAi);
  const german = navigator.language.startsWith("de");
  return <label className="inline-flex items-center gap-2 text-sm" title={german
    ? "Nur ein KI-Agent darf diese Frage übernehmen. Ohne freien Agenten wartet der Auftrag."
    : "Only an AI agent may claim this question. It waits if no agent is available."}>
    <input type="checkbox" checked={checked} onChange={e => useStore.setState({ forceAi: e.target.checked })} />
    {german ? "KI-Auswertung erzwingen" : "Force AI evaluation"}
  </label>;
}
