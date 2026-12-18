/**
 * Notificações LOCAIS (sem servidor). Função pura `planNotifications` decide o que enviar,
 * evitando repetição a cada atualização de preço. Entrega via Notification API (web);
 * no APK use @capacitor/local-notifications (ver docs/ARQUITETURA.md).
 */
import type { AnalysisResult } from "./engine/engine";
import type { Settings } from "./types";

export interface NotifState {
  sent: Record<string, number>;
  lastAt: number;
  lastRegime: string | null;
}
export const emptyNotifState = (): NotifState => ({ sent: {}, lastAt: 0, lastRegime: null });

export interface PlannedNotification {
  key: string;
  kind: "technical" | "informative";
  title: string;
  body: string;
}

export function planNotifications(a: AnalysisResult, settings: Settings, state: NotifState, now: number): { send: PlannedNotification[]; state: NotifState } {
  const next: NotifState = { sent: { ...state.sent }, lastAt: state.lastAt, lastRegime: state.lastRegime };
  const cfg = settings.notifications;
  if (!a.ready || !a.evaluation) return { send: [], state: next };
  const candidates: PlannedNotification[] = [];
  const lastEvt = (k: string) => [...a.events].reverse().find((e) => e.kind === k);
  const tag = "Alerta técnico — informativo, não é recomendação.";
  if (a.buyStatus === "OPORTUNIDADE EXCEPCIONAL" || a.buyStatus === "OPORTUNIDADE FORTE" || a.buyStatus === "OPORTUNIDADE DE COMPRA")
    candidates.push({ key: `OPP:${a.evaluation.iD}`, kind: "informative", title: `Oportunidade de acumulação (${a.buyStatus.replace("OPORTUNIDADE ", "").toLowerCase()})`, body: `Zona historicamente favorável segundo o motor ACUMULA-2 — reforço em tranches da reserva. ${tag}` });
  if (a.partialStatus === "SELL PARCIAL SUGERIDO") candidates.push({ key: `SP:${lastEvt("SELL_PARCIAL")?.time}`, kind: "technical", title: "SELL PARCIAL sugerido (15%)", body: "Exaustão parabólica em bull avançado. Não indica fim do ciclo. " + tag });
  if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") candidates.push({ key: `ST:${lastEvt("SELL_TOP")?.time}`, kind: "technical", title: "Alerta estrutural ativo", body: "Ciclo avançado com estrutura quebrada. Realização em parcelas pequenas; núcleo permanece. " + tag });
  const regime = a.evaluation.regime;
  if (state.lastRegime && state.lastRegime !== regime.regime) candidates.push({ key: `REG:${regime.regime}:${a.evaluation.iD}`, kind: "informative", title: "Mudança de regime", body: `O regime passou para ${regime.label}. Aviso informativo.` });
  next.lastRegime = regime.regime;

  const send: PlannedNotification[] = [];
  if (cfg.enabled && now - state.lastAt >= cfg.minIntervalMin * 60_000) {
    for (const c of candidates) {
      if (next.sent[c.key]) continue;
      if (c.kind === "technical" && !cfg.technical) continue;
      if (c.kind === "informative" && !cfg.informative) continue;
      send.push(c);
      next.sent[c.key] = now;
      break; // no máximo 1 notificação por janela de frequência
    }
    if (send.length) next.lastAt = now;
  }
  return { send, state: next };
}

export async function requestPermission(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  return (await Notification.requestPermission()) === "granted";
}

export function deliver(n: PlannedNotification) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  new Notification(`${n.kind === "technical" ? "⚙ Alerta técnico" : "ℹ Aviso"}: ${n.title}`, { body: n.body, tag: n.key });
}
