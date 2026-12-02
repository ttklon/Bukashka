import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VERIFIABLE_TICKET_SPACE,
  buildCaseTicketTable,
  resolveTicketRow,
  rollToTicket,
  applyMultiModeAutoRtp,
  simulateMultiModeCohort,
} from '../src/shared/ticket-ranges.ts';
import { evaluateAutoRtpController } from '../src/shared/auto-rtp-controller.ts';
import { DEFAULT_ECONOMY } from '../src/shared/economy-config.ts';
import { YIELD_PRESETS } from '../src/shared/treasury-engine.ts';
import { checkPromo } from '../src/shared/promos.ts';
import type { CaseItem } from '../src/shared/types.ts';

const MOCK_ITEMS: CaseItem[] = [
  {
    skin: { id: 'knife-1', name: '★ Karambit | Doppler', weapon: 'Karambit', rarity: 'Extraordinary', image: '/img/1.png' },
    tier: 'Extraordinary',
    chance: 0.0026,
    price: 45000,
  },
  {
    skin: { id: 'ak-1', name: 'AK-47 | Asiimov', weapon: 'AK-47', rarity: 'Covert', image: '/img/2.png' },
    tier: 'Covert',
    chance: 0.0174,
    price: 3800,
  },
  {
    skin: { id: 'm4-1', name: 'M4A1-S | Hyper Beast', weapon: 'M4A1-S', rarity: 'Classified', image: '/img/3.png' },
    tier: 'Classified',
    chance: 0.08,
    price: 950,
  },
  {
    skin: { id: 'usp-1', name: 'USP-S | Cortex', weapon: 'USP-S', rarity: 'Restricted', image: '/img/4.png' },
    tier: 'Restricted',
    chance: 0.25,
    price: 240,
  },
  {
    skin: { id: 'glock-1', name: 'Glock-18 | Moonrise', weapon: 'Glock-18', rarity: 'Mil-Spec Grade', image: '/img/5.png' },
    tier: 'Mil-Spec Grade',
    chance: 0.65,
    price: 65,
  },
];

describe('P39 — Verifiable Ticket Space 1..100,000 (Skin.Club / Key-Drop standard)', () => {
  it('builds a gapless, non-overlapping 1..100,000 ticket table for any CS2 case', () => {
    const rows = buildCaseTicketTable(MOCK_ITEMS);
    assert.equal(rows.length, MOCK_ITEMS.length);
    assert.equal(rows[0]!.startTicket, 1);
    assert.equal(rows[rows.length - 1]!.endTicket, VERIFIABLE_TICKET_SPACE);

    let totalTickets = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]!;
      assert.ok(row.startTicket <= row.endTicket, 'startTicket must be <= endTicket');
      if (i > 0) {
        assert.equal(row.startTicket, rows[i - 1]!.endTicket + 1, 'contiguous ranges with zero gaps');
      }
      totalTickets += row.endTicket - row.startTicket + 1;
    }
    assert.equal(totalTickets, VERIFIABLE_TICKET_SPACE);
  });

  it('deterministically maps float rolls [0, 1) to exact ticket numbers and skins', () => {
    const rows = buildCaseTicketTable(MOCK_ITEMS);
    assert.equal(rollToTicket(0), 1);
    assert.equal(rollToTicket(0.999999), VERIFIABLE_TICKET_SPACE);

    const rareHit = resolveTicketRow(rows, rollToTicket(0.0005));
    assert.equal(rareHit?.skinId, 'knife-1');

    const tailHit = resolveTicketRow(rows, rollToTicket(0.999));
    assert.equal(tailHit?.skinId, 'glock-1');
  });
});

describe('P39 — Multi-Mode Auto-RTP Controller & CIS Pro Yield Preset', () => {
  it('applies cis_pro (85% RTP) preset accurately', () => {
    const preset = YIELD_PRESETS.cis_pro;
    assert.ok(preset, 'cis_pro preset exists');
    assert.equal(preset.patch.targetRtp, 0.85);

    const nextCfg = { ...DEFAULT_ECONOMY, ...preset.patch };
    assert.equal(nextCfg.targetRtp, 0.85);
    assert.equal(nextCfg.sellbackRate, 0.88);
    assert.equal(nextCfg.changerEdge, 0.1);
  });

  it('tightens house edge across all 10 game modes when treasury enters stabilizing state', () => {
    const base = { ...DEFAULT_ECONOMY, ...YIELD_PRESETS.cis_pro.patch };
    const snap = evaluateAutoRtpController({
      enabled: true,
      targetRtp: base.targetRtp,
      realTurnover: 200_000,
      realCashPaidPrizes: 190_000,
      bonusSpend: 8_000,
    });
    assert.equal(snap.state, 'stabilizing');

    const defended = applyMultiModeAutoRtp(base, snap);
    assert.ok(defended.targetRtp < base.targetRtp, 'Case RTP tightened in defense mode');
    assert.ok(defended.upgradeEdge > base.upgradeEdge, 'Upgrade edge raised in defense mode');
    assert.ok(defended.changerEdge > base.changerEdge, 'Changer edge raised in defense mode');
    assert.ok(defended.crashEdge > base.crashEdge, 'Crash edge raised in defense mode');
    assert.ok(defended.minesEdge > base.minesEdge, 'Mines edge raised in defense mode');
    assert.ok(defended.sellbackRate <= base.sellbackRate, 'Sellback rate tightened or held');
  });
});

describe('P39 — Multi-Mode 100-Player Cohort P&L Simulator & Deposit Promo Codes', () => {
  it('guarantees positive net cash profit for the owner across all commercial presets', () => {
    for (const presetId of ['streamer', 'balanced', 'high_yield', 'cis_pro'] as const) {
      const cfg = { ...DEFAULT_ECONOMY, ...YIELD_PRESETS[presetId].patch };
      const cohort = simulateMultiModeCohort({
        players: 100,
        avgDepositRub: 2500,
        promoDepositBonusPct: 15,
        economy: cfg,
        seed: 424242,
      });

      assert.equal(cohort.players, 100);
      assert.ok(cohort.grossDepositsRub > 100_000);
      assert.equal(cohort.modes.length, 5);
      assert.ok(
        cohort.netOwnerCashProfitRub > 0,
        `Preset ${presetId} must generate positive net owner cash profit (got ${cohort.netOwnerCashProfitRub})`,
      );
      assert.ok(cohort.netOwnerRoiPct > 20, `Preset ${presetId} net cash margin > 20%`);
    }
  });

  it('validates deposit_percent promo codes cleanly alongside balance codes', () => {
    const base = {
      code: 'ARENA15',
      kind: 'deposit_percent' as const,
      amount: 15,
      percent: 15,
      maxUses: 5000,
      uses: 12,
      expiresAt: null,
      active: true,
    };

    const ok = checkPromo({ ...base, usedCodes: [] });
    assert.equal(ok.ok, true);

    const used = checkPromo({ ...base, usedCodes: ['ARENA15'] });
    assert.equal(used.ok, false);
    if (!used.ok) assert.equal(used.reason, 'used');
  });
});
