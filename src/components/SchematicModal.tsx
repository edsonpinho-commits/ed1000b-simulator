import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode2, GitBranch, Table2, X } from 'lucide-react';
import {
  SchematicGate,
  extractSchematic,
  generateTruthTable,
} from '../sim/schematic';
import { LabControlsState, PlacedIc, Wire } from '../sim/types';

interface SchematicModalProps {
  ics: PlacedIc[];
  wires: Wire[];
  controls: LabControlsState;
  onClose: () => void;
}

function renderGateSymbol(gate: SchematicGate, showPinAnnotations: boolean) {
  const { x, y, width: w, height: h, kind } = gate;
  const stroke = '#1c4e6d';
  const fill = '#ffffff';
  const bubbleR = 5.5;

  const pinY = (isOut: boolean, idx: number) => {
    const list = isOut ? gate.outputs : gate.inputs;
    if (list.length === 1) return y + h / 2;
    const pad = kind === 'DFF' || kind === 'CNT' ? 16 : 14;
    return y + pad + ((h - pad * 2) * idx) / (list.length - 1);
  };

  let body: React.ReactNode = null;

  if (kind === 'AND' || kind === 'NAND') {
    const bodyW = kind === 'NAND' ? w - bubbleR * 2 : w;
    const r = h / 2;
    const flatX = x + bodyW - r;
    const d = `M ${x},${y} L ${flatX},${y} A ${r},${r} 0 0 1 ${flatX},${y + h} L ${x},${y + h} Z`;
    body = (
      <>
        <path d={d} fill={fill} stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
        {kind === 'NAND' && (
          <circle
            cx={x + bodyW + bubbleR}
            cy={y + h / 2}
            r={bubbleR}
            fill={fill}
            stroke={stroke}
            strokeWidth={2.5}
          />
        )}
      </>
    );
  } else if (kind === 'OR' || kind === 'XOR') {
    const xOff = kind === 'XOR' ? 8 : 0;
    const x0 = x + xOff;
    const tipX = x + w;
    const d = `M ${x0},${y} Q ${x0 + 18},${y + h / 2} ${x0},${y + h} Q ${x0 + (tipX - x0) * 0.58},${y + h} ${tipX},${y + h / 2} Q ${x0 + (tipX - x0) * 0.58},${y} ${x0},${y} Z`;
    body = (
      <>
        {kind === 'XOR' && (
          <path
            d={`M ${x},${y} Q ${x + 18},${y + h / 2} ${x},${y + h}`}
            fill="none"
            stroke={stroke}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        )}
        <path d={d} fill={fill} stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
        {/* Tiny input stubs bridging the curved back of OR/XOR to x */}
        {gate.inputs.map((inp, idx) => {
          const py = pinY(false, idx);
          return (
            <line
              key={inp.pin}
              x1={x}
              y1={py}
              x2={x0 + 8}
              y2={py}
              stroke="#0f172a"
              strokeWidth={2.2}
            />
          );
        })}
      </>
    );
  } else if (kind === 'NOT') {
    const tipX = x + w - bubbleR * 2;
    const d = `M ${x},${y + 4} L ${tipX},${y + h / 2} L ${x},${y + h - 4} Z`;
    body = (
      <>
        <path d={d} fill={fill} stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
        <circle
          cx={tipX + bubbleR}
          cy={y + h / 2}
          r={bubbleR}
          fill={fill}
          stroke={stroke}
          strokeWidth={2.5}
        />
      </>
    );
  } else if (kind === 'DFF' || kind === 'CNT') {
    body = (
      <>
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={4}
          fill={fill}
          stroke={stroke}
          strokeWidth={2.5}
        />
        <text
          x={x + w / 2}
          y={y + h / 2 + 4}
          textAnchor="middle"
          fontSize={12}
          fontWeight={700}
          fontFamily="JetBrains Mono, monospace"
          fill="#1c4e6d"
        >
          {kind === 'CNT' ? '7490' : 'D-FF'}
        </text>
        {/* Internal pin labels inside D-FF box */}
        {gate.inputs.map((inp, idx) => {
          const py = pinY(false, idx);
          const short = kind === 'CNT' ? inp.name : inp.name.replace(/^[12]/, '');
          const isClk = short === 'CLK' || short === 'CKA' || short === 'CKB';
          const fallingEdge = kind === 'CNT' && isClk; // 7490 counts on the falling edge: clock with a bubble
          return (
            <g key={inp.pin}>
              {isClk && (
                <path
                  d={`M ${x},${py - 5} L ${x + 8},${py} L ${x},${py + 5}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={1.8}
                />
              )}
              {fallingEdge && <circle cx={x - 4} cy={py} r={3.5} fill={fill} stroke={stroke} strokeWidth={1.6} />}
              <text
                x={x + (isClk ? 11 : 6)}
                y={py + 3.5}
                fontSize={9.5}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
                fill="#334155"
              >
                {short}
              </text>
            </g>
          );
        })}
        {gate.outputs.map((out, idx) => {
          const py = pinY(true, idx);
          const short = out.name.replace(/^[12]/, '');
          return (
            <text
              key={out.pin}
              x={x + w - 6}
              y={py + 3.5}
              textAnchor="end"
              fontSize={10}
              fontWeight={700}
              fontFamily="JetBrains Mono, monospace"
              fill="#334155"
            >
              {short}
            </text>
          );
        })}
      </>
    );
  }

  return (
    <g key={gate.id}>
      {body}
      {showPinAnnotations && (
        <>
          <text
            x={x + w / 2}
            y={y - 6}
            textAnchor="middle"
            fontSize={10}
            fontWeight={700}
            fontFamily="JetBrains Mono, monospace"
            fill="#475569"
          >
            {gate.unitLabel}
          </text>
          {gate.inputs.map((inp, idx) => (
            <text
              key={`ip-${inp.pin}`}
              x={x - 5}
              y={pinY(false, idx) - 4}
              textAnchor="end"
              fontSize={9}
              fontFamily="JetBrains Mono, monospace"
              fill="#64748b"
            >
              {inp.pin}
            </text>
          ))}
          {gate.outputs.map((out, idx) => (
            <text
              key={`op-${out.pin}`}
              x={x + w + 5}
              y={pinY(true, idx) - 4}
              textAnchor="start"
              fontSize={9}
              fontFamily="JetBrains Mono, monospace"
              fill="#64748b"
            >
              {out.pin}
            </text>
          ))}
        </>
      )}
    </g>
  );
}

export const SchematicModal: React.FC<SchematicModalProps> = ({
  ics,
  wires,
  controls,
  onClose,
}) => {
  const [showPinAnnotations, setShowPinAnnotations] = useState(false);
  const [includeTableInPng, setIncludeTableInPng] = useState(true);
  const [customInLabels, setCustomInLabels] = useState<Record<string, string>>({});
  const [customOutLabels, setCustomOutLabels] = useState<Record<string, string>>({});
  const [copiedMd, setCopiedMd] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const schematic = useMemo(
    () => extractSchematic(ics, wires, controls),
    [ics, wires, controls]
  );

  const truthTable = useMemo(
    () =>
      generateTruthTable(
        ics,
        wires,
        controls,
        schematic,
        customInLabels,
        customOutLabels
      ),
    [ics, wires, controls, schematic, customInLabels, customOutLabels]
  );

  const getInLabel = (id: string, fallback: string) =>
    customInLabels[id]?.trim() || fallback;
  const getOutLabel = (id: string, fallback: string) =>
    customOutLabels[id]?.trim() || fallback;

  // Build combined SVG string (either pure schematic or schematic + truth table)
  const buildExportSvgString = (withTable: boolean): { svgText: string; w: number; h: number } => {
    const svgEl = svgRef.current;
    if (!svgEl) return { svgText: '', w: schematic.width, h: schematic.height };

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    if (!withTable || truthTable.rows.length === 0) {
      clone.setAttribute('width', String(schematic.width));
      clone.setAttribute('height', String(schematic.height));
      return {
        svgText: new XMLSerializer().serializeToString(clone),
        w: schematic.width,
        h: schematic.height,
      };
    }

    // Append a clean vector Truth Table + Boolean Expressions block below the diagram
    const colCount = truthTable.inputDefaultLabels.length + truthTable.outputDefaultLabels.length;
    const cellW = 54;
    const cellH = 26;
    const tableW = colCount * cellW;
    const tableH = (truthTable.rows.length + 1) * cellH;
    const exportExprs = [
      ...truthTable.expressions,
      ...truthTable.minimalExpressions
        .filter((m, i) => m !== truthTable.expressions[i])
        .map((m) => `mín.: ${m}`),
    ];
    const exprH = exportExprs.length * 24 + 16;
    const totalW = Math.max(schematic.width, tableW + 80);
    const tableStartY = schematic.height + 24;
    const totalH = tableStartY + exprH + tableH + 36;

    clone.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    clone.setAttribute('width', String(totalW));
    clone.setAttribute('height', String(totalH));

    // Stretch white background rect
    const bgRect = clone.querySelector('rect[data-bg="true"]');
    if (bgRect) {
      bgRect.setAttribute('width', String(totalW));
      bgRect.setAttribute('height', String(totalH));
    }

    const ns = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(ns, 'g');

    // Divider line
    const div = document.createElementNS(ns, 'line');
    div.setAttribute('x1', '36');
    div.setAttribute('y1', String(schematic.height + 6));
    div.setAttribute('x2', String(totalW - 36));
    div.setAttribute('y2', String(schematic.height + 6));
    div.setAttribute('stroke', '#cbd5e1');
    div.setAttribute('stroke-width', '1.5');
    g.appendChild(div);

    // Boolean expressions
    exportExprs.forEach((expr, idx) => {
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', String(totalW / 2));
      t.setAttribute('y', String(tableStartY + 14 + idx * 24));
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('font-family', 'JetBrains Mono, Consolas, monospace');
      t.setAttribute('font-size', '15');
      t.setAttribute('font-weight', '700');
      t.setAttribute('fill', '#0f172a');
      t.textContent = expr;
      g.appendChild(t);
    });

    // Truth table box centered
    const startX = (totalW - tableW) / 2;
    const startY = tableStartY + exprH;
    const headers = [...truthTable.inputDefaultLabels, ...truthTable.outputDefaultLabels];
    const inLen = truthTable.inputDefaultLabels.length;

    // Header background
    const hdrBg = document.createElementNS(ns, 'rect');
    hdrBg.setAttribute('x', String(startX));
    hdrBg.setAttribute('y', String(startY));
    hdrBg.setAttribute('width', String(tableW));
    hdrBg.setAttribute('height', String(cellH));
    hdrBg.setAttribute('fill', '#e2e8f0');
    g.appendChild(hdrBg);

    headers.forEach((hLabel, ci) => {
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', String(startX + ci * cellW + cellW / 2));
      txt.setAttribute('y', String(startY + 18));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('font-family', 'Inter, Arial, sans-serif');
      txt.setAttribute('font-size', '13');
      txt.setAttribute('font-weight', '700');
      txt.setAttribute('fill', ci >= inLen ? '#1c4e6d' : '#0f172a');
      txt.textContent = hLabel;
      g.appendChild(txt);
    });

    truthTable.rows.forEach((row, ri) => {
      const ry = startY + (ri + 1) * cellH;
      if (ri % 2 === 1) {
        const zebra = document.createElementNS(ns, 'rect');
        zebra.setAttribute('x', String(startX));
        zebra.setAttribute('y', String(ry));
        zebra.setAttribute('width', String(tableW));
        zebra.setAttribute('height', String(cellH));
        zebra.setAttribute('fill', '#f8fafc');
        g.appendChild(zebra);
      }
      const cells = [...row.inputBits, ...row.outputBits];
      cells.forEach((val, ci) => {
        const txt = document.createElementNS(ns, 'text');
        txt.setAttribute('x', String(startX + ci * cellW + cellW / 2));
        txt.setAttribute('y', String(ry + 18));
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('font-family', 'JetBrains Mono, Consolas, monospace');
        txt.setAttribute('font-size', '13');
        txt.setAttribute('font-weight', ci >= inLen && val === 1 ? '700' : '500');
        txt.setAttribute('fill', ci >= inLen && val === 1 ? '#1c4e6d' : '#1e293b');
        txt.textContent = String(val);
        g.appendChild(txt);
      });
    });

    // Outer table border + vertical separator between inputs and outputs
    const tblBorder = document.createElementNS(ns, 'rect');
    tblBorder.setAttribute('x', String(startX));
    tblBorder.setAttribute('y', String(startY));
    tblBorder.setAttribute('width', String(tableW));
    tblBorder.setAttribute('height', String(tableH));
    tblBorder.setAttribute('fill', 'none');
    tblBorder.setAttribute('stroke', '#475569');
    tblBorder.setAttribute('stroke-width', '1.5');
    g.appendChild(tblBorder);

    const sepX = startX + inLen * cellW;
    const sepLine = document.createElementNS(ns, 'line');
    sepLine.setAttribute('x1', String(sepX));
    sepLine.setAttribute('y1', String(startY));
    sepLine.setAttribute('x2', String(sepX));
    sepLine.setAttribute('y2', String(startY + tableH));
    sepLine.setAttribute('stroke', '#1c4e6d');
    sepLine.setAttribute('stroke-width', '2');
    g.appendChild(sepLine);

    clone.appendChild(g);
    return {
      svgText: new XMLSerializer().serializeToString(clone),
      w: totalW,
      h: totalH,
    };
  };

  const handleDownloadSvg = () => {
    const { svgText } = buildExportSvgString(includeTableInPng);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'esquematico-ed1000b.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    const { svgText, w, h } = buildExportSvgString(includeTableInPng);
    const scale = 2; // 2x Retina PNG for crisp reports
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, w, h);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = 'esquematico-ed1000b.png';
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleCopyMarkdownTable = () => {
    if (truthTable.rows.length === 0) return;
    const headers = [...truthTable.inputDefaultLabels, ...truthTable.outputDefaultLabels];
    const sep = headers.map(() => '---');
    const lines = [
      `| ${headers.join(' | ')} |`,
      `| ${sep.join(' | ')} |`,
      ...truthTable.rows.map((r) => `| ${[...r.inputBits, ...r.outputBits].join(' | ')} |`),
    ];
    if (truthTable.expressions.length > 0) {
      lines.push('', ...truthTable.expressions.map((e) => `**${e}**`));
      const minimal = truthTable.minimalExpressions.filter((m, i) => m !== truthTable.expressions[i]);
      if (minimal.length > 0) {
        lines.push('', 'Soma de produtos mínima (mapa de Karnaugh):', ...minimal.map((m) => `**${m}**`));
      }
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card schematic-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <GitBranch size={20} />
            <h2>Esquemático Lógico & Tabela Verdade</h2>
          </div>
          <button className="icon-btn" onClick={onClose} title="Fechar">
            <X size={18} />
          </button>
        </div>

        {/* Export & Display Options Toolbar */}
        <div className="schematic-toolbar">
          <div className="sch-toggles">
            <label className="ttl-toggle">
              <input
                type="checkbox"
                checked={showPinAnnotations}
                onChange={(e) => setShowPinAnnotations(e.target.checked)}
              />
              <span>Mostrar CIs e pinos</span>
            </label>
            <label className="ttl-toggle">
              <input
                type="checkbox"
                checked={includeTableInPng}
                onChange={(e) => setIncludeTableInPng(e.target.checked)}
              />
              <span>Incluir Tabela Verdade no PNG/SVG</span>
            </label>
          </div>

          <div className="sch-actions">
            <button
              className="mini-btn accent"
              onClick={handleDownloadPng}
              disabled={schematic.gates.length === 0 && schematic.outputs.length === 0}
            >
              <Download size={14} /> Baixar PNG
            </button>
            <button
              className="mini-btn"
              onClick={handleDownloadSvg}
              disabled={schematic.gates.length === 0 && schematic.outputs.length === 0}
            >
              <FileCode2 size={14} /> Baixar SVG
            </button>
          </div>
        </div>

        <div className="schematic-body">
          {schematic.warnings.map((w, i) => (
            <div key={i} className="sch-warning">
              {w}
            </div>
          ))}

          {/* Clean Textbook White-Canvas Schematic Diagram */}
          <div className="schematic-canvas-wrap">
            {schematic.gates.length > 0 || schematic.outputs.length > 0 ? (
              <svg
                ref={svgRef}
                viewBox={`0 0 ${schematic.width} ${schematic.height}`}
                className="schematic-svg"
              >
                <rect
                  data-bg="true"
                  x={0}
                  y={0}
                  width={schematic.width}
                  height={schematic.height}
                  fill="#ffffff"
                />

                {/* Routed Orthogonal Wires */}
                {schematic.wires.map((rw) => {
                  const ptsStr = rw.points.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <g key={rw.id}>
                      <polyline
                        points={ptsStr}
                        fill="none"
                        stroke={rw.isFeedback ? '#475569' : '#0f172a'}
                        strokeWidth={2.4}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        strokeDasharray={rw.isFeedback ? '6 4' : undefined}
                      />
                      {rw.junctions.map((j, ji) => (
                        <circle
                          key={ji}
                          cx={j.x}
                          cy={j.y}
                          r={4}
                          fill="#0f172a"
                          stroke="#1c4e6d"
                          strokeWidth={1.2}
                        />
                      ))}
                    </g>
                  );
                })}

                {/* Input Labels & Lead-in Lines */}
                {schematic.inputs.map((inp) => (
                  <g key={inp.id}>
                    <line
                      x1={inp.x - 16}
                      y1={inp.y}
                      x2={inp.x + 18}
                      y2={inp.y}
                      stroke="#0f172a"
                      strokeWidth={2.4}
                      strokeLinecap="round"
                    />
                    <text
                      x={inp.x - 24}
                      y={inp.y + 6}
                      textAnchor="end"
                      fontSize={19}
                      fontWeight={600}
                      fontFamily="Inter, Arial, sans-serif"
                      fill="#0f172a"
                    >
                      {getInLabel(inp.id, inp.defaultLabel)}
                    </text>
                    {showPinAnnotations && (
                      <text
                        x={inp.x - 24}
                        y={inp.y + 20}
                        textAnchor="end"
                        fontSize={9.5}
                        fontFamily="JetBrains Mono, monospace"
                        fill="#64748b"
                      >
                        ({inp.sourceName})
                      </text>
                    )}
                  </g>
                ))}

                {/* Logic Gate Symbols */}
                {schematic.gates.map((g) => renderGateSymbol(g, showPinAnnotations))}

                {/* Output Labels & Lead-out Lines */}
                {schematic.outputs.map((out) => (
                  <g key={out.id}>
                    <line
                      x1={out.x}
                      y1={out.y}
                      x2={out.x + 36}
                      y2={out.y}
                      stroke="#0f172a"
                      strokeWidth={2.4}
                      strokeLinecap="round"
                    />
                    <text
                      x={out.x + 44}
                      y={out.y + 6}
                      textAnchor="start"
                      fontSize={19}
                      fontWeight={600}
                      fontFamily="Inter, Arial, sans-serif"
                      fill="#0f172a"
                    >
                      {getOutLabel(out.id, out.defaultLabel)}
                    </text>
                    {showPinAnnotations && (
                      <text
                        x={out.x + 44}
                        y={out.y + 20}
                        textAnchor="start"
                        fontSize={9.5}
                        fontFamily="JetBrains Mono, monospace"
                        fill="#64748b"
                      >
                        ({out.jackName})
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            ) : (
              <div className="sch-empty">
                Monte um circuito ligando chaves (<code>SW1–SW5</code>), portas lógicas e pelo menos um LED de saída (<code>D, C, B, A</code>) para visualizar o esquemático aqui!
              </div>
            )}
          </div>

          {/* Inline Label Renamer (so student can match report variables like A, B, S, Cout) */}
          {(schematic.inputs.length > 0 || schematic.outputs.length > 0) && (
            <div className="label-editor-row">
              <span className="le-title">Renomear variáveis:</span>
              {schematic.inputs.map((inp) => (
                <label key={inp.id} className="le-chip">
                  <span>{inp.sourceName}:</span>
                  <input
                    type="text"
                    maxLength={8}
                    value={customInLabels[inp.id] ?? inp.defaultLabel}
                    onChange={(e) =>
                      setCustomInLabels((prev) => ({ ...prev, [inp.id]: e.target.value }))
                    }
                  />
                </label>
              ))}
              {schematic.outputs.map((out) => (
                <label key={out.id} className="le-chip out">
                  <span>{out.jackName}:</span>
                  <input
                    type="text"
                    maxLength={8}
                    value={customOutLabels[out.id] ?? out.defaultLabel}
                    onChange={(e) =>
                      setCustomOutLabels((prev) => ({ ...prev, [out.id]: e.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          )}

          {/* Truth Table + Boolean Expressions Section */}
          <div className="tt-section">
            <div className="tt-header">
              <div className="tt-title-wrap">
                <Table2 size={16} />
                <h3>Tabela Verdade & Expressão Booleana</h3>
              </div>
              {truthTable.rows.length > 0 && (
                <button className="mini-btn" onClick={handleCopyMarkdownTable}>
                  {copiedMd ? <Check size={14} /> : <Copy size={14} />}
                  {copiedMd ? 'Copiado!' : 'Copiar Markdown'}
                </button>
              )}
            </div>

            {truthTable.isSequential && truthTable.sequentialByGates ? (
              <p className="tt-note">
                Este circuito tem <strong>realimentação entre portas</strong> (uma saída volta para a entrada, como num latch S̅R̅ com NANDs ou num oscilador). A saída depende do estado anterior, então não existe uma tabela verdade combinacional — teste os estados (SET, RESET, MANTER) direto na bancada.
              </p>
            ) : truthTable.isSequential ? (
              <p className="tt-note">
                Este circuito contém{' '}
                <strong>
                  {truthTable.sequentialChips
                    .map((t) => (t === '7490' ? 'um contador 7490' : 'um Flip-Flop D (7474)'))
                    .join(' e ')}
                </strong>{' '}
                — circuitos sequenciais dependem do estado anterior e das bordas de clock (não apenas das entradas combinacionais), então não existe tabela verdade combinacional. Use o <strong>Analisador</strong> para ver a sequência ao longo do tempo.
              </p>
            ) : truthTable.rows.length === 0 ? (
              <p className="tt-note">
                Conecte pelo menos uma <strong>Chave Lógica (1–5)</strong> na entrada e um <strong>LED (D, C, B, A)</strong> na saída para gerar a tabela verdade automaticamente.
              </p>
            ) : (
              <>
                {truthTable.expressions.length > 0 && (
                  <div className="expr-row">
                    {truthTable.expressions.map((expr, i) => (
                      <code key={i} className="expr-pill">
                        {expr}
                      </code>
                    ))}
                  </div>
                )}

                {truthTable.minimalExpressions.some((m, i) => m !== truthTable.expressions[i]) && (
                  <div className="expr-minimal">
                    <span className="expr-minimal-label">
                      Soma de produtos mínima <small>(o mesmo resultado do mapa de Karnaugh)</small>
                    </span>
                    <div className="expr-row">
                      {truthTable.minimalExpressions.map((m, i) =>
                        m !== truthTable.expressions[i] ? (
                          <code key={i} className="expr-pill minimal">
                            {m}
                          </code>
                        ) : null
                      )}
                    </div>
                  </div>
                )}

                <div className="tt-table-wrap">
                  <table className="truth-table tt-full">
                    <thead>
                      <tr>
                        {truthTable.inputDefaultLabels.map((lbl, i) => (
                          <th key={`in-${i}`}>
                            {lbl}
                            <small>SW{truthTable.inputSwitchIndices[i] + 1}</small>
                          </th>
                        ))}
                        {truthTable.outputDefaultLabels.map((lbl, i) => (
                          <th key={`out-${i}`} className="tt-out-head">
                            {lbl}
                            <small>{truthTable.outputJackNames[i]}</small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {truthTable.rows.map((row, ri) => (
                        <tr key={ri} className={row.isCurrentState ? 'tt-active-row' : ''}>
                          {row.inputBits.map((b, bi) => (
                            <td key={`ib-${bi}`}>{b}</td>
                          ))}
                          {row.outputBits.map((b, bi) => (
                            <td
                              key={`ob-${bi}`}
                              className={`out-cell ${b === 1 ? 'bit-high' : b === 'X' ? 'bit-err' : 'bit-low'}`}
                            >
                              {b}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="tt-footnote">
                  A linha destacada em azul corresponde ao estado atual das chaves na bancada ED-1000B.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
