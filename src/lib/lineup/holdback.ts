// 자사 채널 방영 가능 일시 계산(2026-11-25, docs/lineup/HOLDBACK_DESIGN.md) — 순수 함수.
// ENA 본방 한 회가 끝나는 시각(= 자리 시작 시각 + ENA 방송 길이) + 규칙의 채널별 대기일 뒤부터 그 채널에서 방영할 수 있다.
// 방송 길이는 서버가 실제 방송 기록(ratings)의 같은 자리 방송 길이 중간값으로 준다(data.holdbackMinutes). 없으면 시각은 비우고 날짜만 낸다(추정 금지).
import { addDays } from "./dates";
import { airingsOf, hasNextRun, hasPrevRun, hiatusBySlot } from "./airings";
import { holdbackRuleFor, type OwnChannel } from "./holdbackRules";
import type { LineupPayload } from "./types";
import { runGenre, runTitle } from "./viewModel";

export interface HoldbackSlotMark {
  key: string;
  workId: string;
  runId: string;
  title: string;
  shortTitle: string | null;
  episode: string; // '3회' (모르면 '')
  channel: string;
  enaDate: string; // ENA 본방 방송일(방송일 기준)
  date: string; // 방영 가능 시작 날짜(달력 날짜)
  time: string | null; // 'HH:mm' — ENA 방송 길이를 모르면 null
  /** time이 그 회차의 실제 방송 종료 기록에서 나왔는지(아니면 같은 자리 방송 길이 중간값으로 계산한 추정 — 화면은 '≈') */
  actual: boolean;
  delay: number; // 대기일(0 = ENA 방송 종료 직후)
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** channel(자사 채널 코드)에서 방영 가능해지는 시점들 — [from, to] 안에 들어오는 것만. ENA 자신이나 규칙에 없는 채널이면 빈 목록. */
export function holdbackMarks(data: LineupPayload, channel: string, from: string, to: string): HoldbackSlotMark[] {
  if (channel === "ENA") return [];
  const works = new Map(data.works.map((w) => [w.id, w]));
  const slots = new Map(data.slots.map((s) => [s.id, s]));
  const outlets = new Map(data.outlets.map((o) => [o.id, o]));
  const hiatusMap = hiatusBySlot(data);
  const out: HoldbackSlotMark[] = [];
  for (const r of data.runs) {
    const slot = slots.get(r.slotId);
    const outlet = slot ? outlets.get(slot.outletId) : undefined;
    if (!slot || outlet?.code !== "ENA" || r.runKind !== "series" || !r.workId || !r.startDate || r.startPrecision !== "day") continue;
    const work = works.get(r.workId);
    if (!work) continue;
    const rule = holdbackRuleFor(work.title, runGenre(r, work, slot));
    const delay = rule?.delays[channel as OwnChannel];
    const after = rule?.afterSeriesEnd?.[channel as OwnChannel];
    if (!rule || (delay === undefined && after === undefined)) continue;
    const minutes = data.holdbackMinutes?.[work.id] ?? null;
    const floor = rule.notBeforeMinute ?? null;
    const continues = hasNextRun(r, data.runs);
    const base = { skip: hiatusMap.get(slot.id), continues, continued: hasPrevRun(r, data.runs) };
    /** 한 회의 방영 가능 시점 — 이미 방송된 회차는 실제 종료 시각, 아직이면 같은 자리 방송 길이 중간값. 규칙의 '이 시각 이전 불가'를 넘으면 그 시각으로 올린다 */
    const availAt = (d: string, wait: number) => {
      const actualEnd = data.holdbackEnds?.[work.id]?.[d] ?? null;
      let endMin = actualEnd ?? (slot.startMinute !== null && minutes !== null ? slot.startMinute + minutes : null);
      let exact = actualEnd !== null;
      if (endMin !== null && floor !== null && endMin < floor) {
        endMin = floor;
        exact = true;
      }
      return { date: addDays(d, wait + (endMin !== null ? Math.floor(endMin / 1440) : 0)), time: endMin !== null ? hhmm(endMin) : null, exact };
    };
    // 방송일·회차는 공통 함수(P0-03·P0-05·P0-07): 휴방·회차 별도 반영, 끝·편수를 모르면 첫 방송 하루만(미래 가상 회차를 만들지 않는다)
    if (delay !== undefined) {
      for (const a of airingsOf(r, slot, { work, ...base, until: to })) {
        const v = availAt(a.date, delay);
        if (v.date < from || v.date > to) continue;
        out.push({
          key: `hb:${r.id}:${a.date}:${channel}`, workId: work.id, runId: r.id, title: runTitle(r, work), shortTitle: work.shortTitle, episode: a.label,
          channel, enaDate: a.date, date: v.date, time: v.time, actual: v.exact, delay,
        });
      }
    } else if (after !== undefined && !continues && r.endPrecision === "day" && r.endDate) {
      // 종영 뒤에야 가능 — 마지막 회 ENA 방송 종료 + 대기일, 한 번만(끝 날짜를 하루 단위로 아는 편성만)
      const last = airingsOf(r, slot, { work, ...base, until: r.endDate }).at(-1);
      if (!last) continue;
      const v = availAt(last.date, after);
      if (v.date < from || v.date > to) continue;
      out.push({
        key: `hb:${r.id}:end:${channel}`, workId: work.id, runId: r.id, title: runTitle(r, work), shortTitle: work.shortTitle, episode: `종영+${after}일`,
        channel, enaDate: last.date, date: v.date, time: v.time, actual: v.exact, delay: after,
      });
    }
  }
  return out;
}
