import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, Trash2, X } from 'lucide-react';
import { getElectricalGroup, getIcPinHoleId } from '../sim/boardLayout';
import { IC_CATALOG } from '../sim/icCatalog';
import { LogicLevel, PlacedIc, SimulationResult, Wire } from '../sim/types';

/**
 * Analisador lógico: grava o nível de alguns sinais a cada mudança da simulação e
 * desenha o diagrama de tempo (como no relatório de flip-flops e contadores).
 */

interface ChannelDef {
  id: string; // 'panel:clk1' or 'pin:<icId>:<pin>'
  label: string;
  node: string; // electrical group to look up in holeGroupMap
}

interface Sample {
  t: number; // ms (performance.now)
  levels: Record<string, LogicLevel>;
}

interface LogicAnalyzerProps {
  open: boolean;
  onClose: () => void;
  sim: SimulationResult;
  ics: PlacedIc[];
  wires: Wire[];
}

const PANEL_CHANNELS: ChannelDef[] = [
  { id: 'panel:clk1', label: 'CLK 1Hz', node: 'panel:clk1' },
  { id: 'panel:clk10', label: 'CLK 10Hz', node: 'panel:clk10' },
  { id: 'panel:clk100', label: 'CLK 100Hz', node: 'panel:clk100' },
  { id: 'panel:pulser_pos', label: 'PULSER +', node: 'panel:pulser_pos' },
  { id: 'panel:pulser_neg', label: 'PULSER −', node: 'panel:pulser_neg' },
  { id: 'panel:pb1_a', label: 'Botão PB', node: 'panel:pb1_a' },
  { id: 'panel:sw1', label: 'Chave 1', node: 'panel:sw1' },
  { id: 'panel:sw2', label: 'Chave 2', node: 'panel:sw2' },
  { id: 'panel:sw3', label: 'Chave 3', node: 'panel:sw3' },
  { id: 'panel:sw4', label: 'Chave 4', node: 'panel:sw4' },
  { id: 'panel:sw5', label: 'Chave 5', node: 'panel:sw5' },
  { id: 'panel:led_L_D', label: 'LED Esq. D', node: 'panel:led_L_D' },
  { id: 'panel:led_L_C', label: 'LED Esq. C', node: 'panel:led_L_C' },
  { id: 'panel:led_L_B', label: 'LED Esq. B', node: 'panel:led_L_B' },
  { id: 'panel:led_L_A', label: 'LED Esq. A', node: 'panel:led_L_A' },
  { id: 'panel:led_R_D', label: 'LED Dir. D', node: 'panel:led_R_D' },
  { id: 'panel:led_R_C', label: 'LED Dir. C', node: 'panel:led_R_C' },
  { id: 'panel:led_R_B', label: 'LED Dir. B', node: 'panel:led_R_B' },
  { id: 'panel:led_R_A', label: 'LED Dir. A', node: 'panel:led_R_A' },
  { id: 'panel:buzzer', label: 'Buzzer', node: 'panel:buzzer' },
  { id: 'panel:ac5v', label: 'AC 5V', node: 'panel:ac5v' },
];

const MAX_SAMPLES = 4000;
const WINDOWS_S = [2, 5, 10, 30];
const EVENT_WINDOW = 40;
const PLOT_W = 1000;
const ROW_H = 26;

type Segment = { x0: number; x1: number; lv: LogicLevel };

function levelY(lv: LogicLevel): number {
  if (lv === 'H') return 5;
  if (lv === 'L') return ROW_H - 7;
  return ROW_H / 2;
}

function buildSegments(samples: Sample[], channelId: string, mode: 'time' | 'events', windowMs: number, now: number): Segment[] {
  const segs: Segment[] = [];
  if (samples.length === 0) return segs;
  if (mode === 'events') {
    const slice = samples.slice(-EVENT_WINDOW);
    const w = PLOT_W / EVENT_WINDOW;
    slice.forEach((s, i) => {
      segs.push({ x0: i * w, x1: (i + 1) * w, lv: s.levels[channelId] ?? 'Z' });
    });
    return segs;
  }
  const t0 = now - windowMs;
  const toX = (t: number) => ((t - t0) / windowMs) * PLOT_W;
  for (let i = 0; i < samples.length; i++) {
    const start = samples[i].t;
    const end = i + 1 < samples.length ? samples[i + 1].t : now;
    if (end < t0) continue;
    segs.push({
      x0: Math.max(0, toX(start)),
      x1: Math.min(PLOT_W, toX(end)),
      lv: samples[i].levels[channelId] ?? 'Z',
    });
  }
  return segs;
}

/** Path for H/L parts, with vertical lines at each transition. */
function waveformPath(segs: Segment[]): string {
  let d = '';
  let prev: Segment | null = null;
  for (const s of segs) {
    if (s.lv !== 'H' && s.lv !== 'L') {
      prev = null;
      continue;
    }
    const y = levelY(s.lv);
    if (prev && (prev.lv === 'H' || prev.lv === 'L')) {
      d += ` L${s.x0.toFixed(2)},${y}`;
    } else {
      d += ` M${s.x0.toFixed(2)},${y}`;
    }
    d += ` L${s.x1.toFixed(2)},${y}`;
    prev = s;
  }
  return d.trim();
}

export const LogicAnalyzer: React.FC<LogicAnalyzerProps> = ({ open, onClose, sim, ics, wires }) => {
  const samplesRef = useRef<Sample[]>([]);
  const [, setVersion] = useState(0);
  const [frozen, setFrozen] = useState(false);
  const [mode, setMode] = useState<'time' | 'events'>('time');
  const [windowS, setWindowS] = useState(10);
  const [now, setNow] = useState(() => performance.now());
  const [customChannels, setCustomChannels] = useState<string[] | null>(null);

  // Every channel that can be shown: panel signals + every non-power IC pin
  const allChannels = useMemo<ChannelDef[]>(() => {
    const list = [...PANEL_CHANNELS];
    ics.forEach((ic) => {
      const sameType = ics.filter((o) => o.type === ic.type);
      const tag = sameType.length > 1 ? ` #${sameType.indexOf(ic) + 1}` : '';
      for (const pin of IC_CATALOG[ic.type].pins) {
        if (pin.role === 'vcc' || pin.role === 'gnd' || pin.role === 'nc') continue;
        list.push({
          id: `pin:${ic.id}:${pin.pin}`,
          label: `${ic.type}${tag} p${pin.pin} ${pin.name}`,
          node: getElectricalGroup(getIcPinHoleId(ic.board, ic.startCol, pin.pin)),
        });
      }
    });
    return list;
  }, [ics]);

  // Automatic channel list: panel signals that have a wire attached
  const autoChannels = useMemo(() => {
    const wired = new Set<string>();
    for (const w of wires) {
      wired.add(w.from);
      wired.add(w.to);
    }
    return PANEL_CHANNELS.filter((c) => wired.has(c.node)).map((c) => c.id);
  }, [wires]);

  const shownIds = (customChannels ?? autoChannels).filter((id) => allChannels.some((c) => c.id === id));
  const shown = shownIds.map((id) => allChannels.find((c) => c.id === id)!);

  // Record a sample whenever the simulation changes (only if some level changed)
  useEffect(() => {
    if (frozen) return;
    const levels: Record<string, LogicLevel> = {};
    for (const ch of allChannels) {
      const root = sim.holeGroupMap.get(ch.node) ?? ch.node;
      levels[ch.id] = sim.nodeStates.get(root) ?? 'Z';
    }
    const samples = samplesRef.current;
    const last = samples[samples.length - 1];
    if (last && allChannels.every((c) => last.levels[c.id] === levels[c.id])) return;
    samples.push({ t: performance.now(), levels });
    if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
    setVersion((v) => v + 1);
  }, [sim, allChannels, frozen]);

  // Scroll the time axis while the panel is open
  useEffect(() => {
    if (!open || frozen || mode !== 'time') return;
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, [open, frozen, mode]);

  if (!open) return null;

  const windowMs = windowS * 1000;
  const samples = samplesRef.current;
  const viewNow = frozen && samples.length > 0 ? Math.max(now, samples[samples.length - 1].t) : now;
  const segmentsByChannel = shown.map((ch) => buildSegments(samples, ch.id, mode, windowMs, viewNow));

  const addChannel = (id: string) => {
    if (!id) return;
    setCustomChannels((cur) => [...(cur ?? autoChannels), id]);
  };
  const removeChannel = (id: string) => {
    setCustomChannels((cur) => (cur ?? autoChannels).filter((c) => c !== id));
  };

  const clear = () => {
    samplesRef.current = [];
    setNow(performance.now());
    setVersion((v) => v + 1);
  };

  const ticks =
    mode === 'time'
      ? Array.from({ length: windowS + 1 }, (_, i) => ({
          x: (i / windowS) * PLOT_W,
          label: `${i - windowS}s`,
        })).filter((_, i) => windowS <= 10 || i % 5 === 0)
      : Array.from({ length: EVENT_WINDOW / 5 + 1 }, (_, i) => ({
          x: ((i * 5) / EVENT_WINDOW) * PLOT_W,
          label: `${i * 5}`,
        }));

  /** Standalone SVG (white background) for reports. */
  const downloadSvg = () => {
    const labelW = 150;
    const rowGap = 10;
    const h = 40 + shown.length * (ROW_H + rowGap) + 20;
    const w = labelW + PLOT_W + 30;
    const parts: string[] = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Consolas, monospace">`);
    parts.push(`<rect width="${w}" height="${h}" fill="#ffffff"/>`);
    parts.push(`<text x="12" y="22" font-size="14" font-weight="700" fill="#0f172a">Diagrama de tempo — ED-1000B (${mode === 'time' ? `últimos ${windowS} s` : `últimos ${EVENT_WINDOW} eventos`})</text>`);
    ticks.forEach((t) => {
      const x = labelW + t.x;
      parts.push(`<line x1="${x}" y1="32" x2="${x}" y2="${h - 18}" stroke="#e2e8f0"/>`);
      parts.push(`<text x="${x}" y="${h - 6}" font-size="10" text-anchor="middle" fill="#64748b">${t.label}</text>`);
    });
    shown.forEach((ch, i) => {
      const y0 = 36 + i * (ROW_H + rowGap);
      parts.push(`<text x="12" y="${y0 + ROW_H / 2 + 4}" font-size="12" fill="#0f172a">${ch.label}</text>`);
      parts.push(`<g transform="translate(${labelW},${y0})">`);
      const segs = segmentsByChannel[i];
      for (const s of segs) {
        if (s.lv === 'Z') parts.push(`<line x1="${s.x0}" y1="${ROW_H / 2}" x2="${s.x1}" y2="${ROW_H / 2}" stroke="#94a3b8" stroke-dasharray="4 3"/>`);
        if (s.lv === 'X') parts.push(`<rect x="${s.x0}" y="3" width="${Math.max(0, s.x1 - s.x0)}" height="${ROW_H - 8}" fill="#fecaca"/>`);
      }
      parts.push(`<path d="${waveformPath(segs)}" fill="none" stroke="#0369a1" stroke-width="2"/>`);
      parts.push('</g>');
    });
    parts.push('</svg>');
    const blob = new Blob([parts.join('\n')], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'diagrama-de-tempo.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const available = allChannels.filter((c) => !shownIds.includes(c.id));

  return (
    <section className="analyzer" aria-label="Analisador lógico">
      <div className="analyzer-toolbar">
        <strong className="analyzer-title">Analisador lógico</strong>
        <div className="analyzer-seg">
          <button className={mode === 'time' ? 'on' : ''} onClick={() => setMode('time')} title="Eixo em segundos">
            Tempo
          </button>
          <button
            className={mode === 'events' ? 'on' : ''}
            onClick={() => setMode('events')}
            title="Cada mudança ocupa a mesma largura (bom para o modo passo a passo)"
          >
            Eventos
          </button>
        </div>
        {mode === 'time' && (
          <select className="analyzer-select" value={windowS} onChange={(e) => setWindowS(Number(e.target.value))}>
            {WINDOWS_S.map((s) => (
              <option key={s} value={s}>
                Janela {s} s
              </option>
            ))}
          </select>
        )}
        <select className="analyzer-select" value="" onChange={(e) => addChannel(e.target.value)}>
          <option value="">+ Adicionar sinal…</option>
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <div className="analyzer-actions">
          <button className="mini-btn" onClick={() => setFrozen((f) => !f)} title={frozen ? 'Continuar gravando' : 'Congelar a tela'}>
            {frozen ? <Play size={13} /> : <Pause size={13} />} {frozen ? 'Continuar' : 'Congelar'}
          </button>
          <button className="mini-btn" onClick={clear} title="Apagar o que foi gravado">
            <Trash2 size={13} /> Limpar
          </button>
          <button className="mini-btn" onClick={downloadSvg} disabled={shown.length === 0} title="Baixar a imagem para o relatório">
            <Download size={13} /> SVG
          </button>
          <button className="mini-btn" onClick={onClose} title="Fechar analisador">
            <X size={13} />
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="analyzer-empty">
          Ligue um fio no clock, numa chave ou num LED, ou use “+ Adicionar sinal” para escolher um pino de CI.
        </p>
      ) : (
        <div className="analyzer-body">
          {shown.map((ch, i) => (
            <div className="analyzer-row" key={ch.id}>
              <div className="analyzer-label" title={ch.label}>
                <span>{ch.label}</span>
                <button onClick={() => removeChannel(ch.id)} title="Remover sinal">
                  <X size={11} />
                </button>
              </div>
              <svg
                className="analyzer-wave"
                viewBox={`0 0 ${PLOT_W} ${ROW_H}`}
                preserveAspectRatio="none"
              >
                {ticks.map((t) => (
                  <line key={t.x} x1={t.x} y1={0} x2={t.x} y2={ROW_H} className="analyzer-grid" vectorEffect="non-scaling-stroke" />
                ))}
                {segmentsByChannel[i].map((s, k) =>
                  s.lv === 'Z' ? (
                    <line key={k} x1={s.x0} y1={ROW_H / 2} x2={s.x1} y2={ROW_H / 2} className="analyzer-z" vectorEffect="non-scaling-stroke" />
                  ) : s.lv === 'X' ? (
                    <rect key={k} x={s.x0} y={3} width={Math.max(0, s.x1 - s.x0)} height={ROW_H - 8} className="analyzer-x" />
                  ) : null
                )}
                <path d={waveformPath(segmentsByChannel[i])} className="analyzer-line" vectorEffect="non-scaling-stroke" />
              </svg>
            </div>
          ))}
          <div className="analyzer-row analyzer-axis">
            <div className="analyzer-label">
              <span className="analyzer-axis-name">{mode === 'time' ? 'tempo' : 'evento'}</span>
            </div>
            <div className="analyzer-ticks">
              {ticks.map((t) => (
                <span key={t.x} style={{ left: `${(t.x / PLOT_W) * 100}%` }}>
                  {t.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
