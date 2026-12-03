// Stage tracker: holds the 7 stage states for one run and persists them to the invoice row
// after every message, so the SSE stream (which polls the row) shows progress live.
import 'server-only';
import { db } from '@/lib/db';
import { CONFIG } from '@/config';
import { STAGES } from '@/types';
import type { CheckResult, StageMessage, StageName, StageState, StageStatus } from '@/types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function freshStages(): StageState[] {
  return STAGES.map((s) => ({
    name: s.name, label: s.label, status: 'pending', started_at: null, ended_at: null, messages: [], checks: [],
  }));
}

export class Tracker {
  stages: StageState[];
  private current: StageName | null = null;

  constructor(private invoiceId: string, stages: StageState[], private paced: boolean) {
    this.stages = stages.length === STAGES.length ? stages : freshStages();
  }

  private get(name: StageName): StageState {
    return this.stages.find((s) => s.name === name)!;
  }

  /** Reset the given stages (and all later ones) to pending — used before (re)running them. */
  resetFrom(name: StageName) {
    const idx = STAGES.findIndex((s) => s.name === name);
    this.stages = this.stages.map((s, i) =>
      i >= idx ? { ...s, status: 'pending', started_at: null, ended_at: null, messages: [], checks: [] } : s,
    );
  }

  async start(name: StageName) {
    this.current = name;
    const s = this.get(name);
    s.status = 'running';
    s.started_at = new Date().toISOString();
    await this.flush();
  }

  /** Add a live message to the running stage (generated from real values). */
  async msg(text: string, level: StageMessage['level'] = 'info') {
    if (!this.current) return;
    this.get(this.current).messages.push({ at: new Date().toISOString(), text, level });
    await this.flush();
    if (this.paced) await sleep(CONFIG.messagePacingMs);
  }

  check(c: CheckResult) {
    if (this.current) this.get(this.current).checks.push(c);
  }

  async end(status: StageStatus = 'done') {
    if (!this.current) return;
    const s = this.get(this.current);
    s.status = status;
    s.ended_at = new Date().toISOString();
    this.current = null;
    await this.flush();
  }

  async skip(name: StageName, reason: string) {
    const s = this.get(name);
    s.status = 'skipped';
    s.messages = [{ at: new Date().toISOString(), text: reason, level: 'info' }];
    await this.flush();
  }

  async flush(extra: Record<string, unknown> = {}) {
    await db().from('invoices').update({ stages: this.stages, ...extra }).eq('id', this.invoiceId);
  }
}
