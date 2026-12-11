import React, { useState } from 'react';
import { X, Cpu } from 'lucide-react';
import { IC_CATALOG, IC_LIST, getPowerPins } from '../sim/icCatalog';
import { IcType } from '../sim/types';

interface DatasheetModalProps {
  initialIc?: IcType;
  onClose: () => void;
  onSelectToPlace?: (type: IcType) => void;
}

const TRUTH_TABLES: Record<IcType, { headers: string[]; rows: string[][] }> = {
  '7400': {
    headers: ['A', 'B', 'Y = (A · B)̅'],
    rows: [
      ['0', '0', '1'],
      ['0', '1', '1'],
      ['1', '0', '1'],
      ['1', '1', '0'],
    ],
  },
  '7404': {
    headers: ['A', 'Y = A̅'],
    rows: [
      ['0', '1'],
      ['1', '0'],
    ],
  },
  '7408': {
    headers: ['A', 'B', 'Y = A · B'],
    rows: [
      ['0', '0', '0'],
      ['0', '1', '0'],
      ['1', '0', '0'],
      ['1', '1', '1'],
    ],
  },
  '7432': {
    headers: ['A', 'B', 'Y = A + B'],
    rows: [
      ['0', '0', '0'],
      ['0', '1', '1'],
      ['1', '0', '1'],
      ['1', '1', '1'],
    ],
  },
  '7486': {
    headers: ['A', 'B', 'Y = A ⊕ B'],
    rows: [
      ['0', '0', '0'],
      ['0', '1', '1'],
      ['1', '0', '1'],
      ['1', '1', '0'],
    ],
  },
  '7474': {
    headers: ['PRE̅', 'CLR̅', 'CLK', 'D', 'Q', 'Q̅'],
    rows: [
      ['0', '1', 'X', 'X', '1', '0'],
      ['1', '0', 'X', 'X', '0', '1'],
      ['0', '0', 'X', 'X', '1*', '1*'],
      ['1', '1', '↑', '1', '1', '0'],
      ['1', '1', '↑', '0', '0', '1'],
      ['1', '1', '0 / 1', 'X', 'Q₀', 'Q̅₀'],
    ],
  },
  '7490': {
    headers: ['R0(1)', 'R0(2)', 'R9(1)', 'R9(2)', 'QD QC QB QA'],
    rows: [
      ['1', '1', '0', 'X', '0 0 0 0'],
      ['1', '1', 'X', '0', '0 0 0 0'],
      ['X', 'X', '1', '1', '1 0 0 1'],
      ['0', 'X', '0', 'X', 'CONTA ↓'],
      ['X', '0', 'X', '0', 'CONTA ↓'],
    ],
  },
};

const pinColor = (role: string) =>
  role === 'vcc' ? '#ef4444' : role === 'gnd' ? '#94a3b8' : role === 'output' ? '#f59e0b' : role === 'nc' ? '#52525b' : '#38bdf8';

export const DatasheetModal: React.FC<DatasheetModalProps> = ({
  initialIc = '7400',
  onClose,
  onSelectToPlace,
}) => {
  const [selected, setSelected] = useState<IcType>(initialIc);
  const ic = IC_CATALOG[selected];
  const table = TRUTH_TABLES[selected];
  const power = getPowerPins(selected);

  const topPins = ic.pins.slice(7).reverse(); // 14 down to 8
  const botPins = ic.pins.slice(0, 7); // 1 up to 7

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-row">
            <Cpu size={20} />
            <h2>Datasheet & Pinagem dos CIs do Laboratório</h2>
          </div>
          <button className="icon-btn" onClick={onClose} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="datasheet-tabs">
          {IC_LIST.map((t) => (
            <button
              key={t}
              className={`ds-tab ${selected === t ? 'active' : ''}`}
              onClick={() => setSelected(t)}
              style={{
                borderBottomColor: selected === t ? IC_CATALOG[t].accentColor : 'transparent',
              }}
            >
              <strong>{t}</strong>
              <span>{IC_CATALOG[t].gateType}</span>
            </button>
          ))}
        </div>

        <div className="datasheet-body">
          <div className="ds-info">
            <div className="ds-badge" style={{ background: ic.accentColor }}>
              {ic.gateType}
            </div>
            <h3>{ic.fullName}</h3>
            <p>{ic.description}</p>
          </div>

          {/* Visual DIP-14 Pinout Diagram */}
          <div className="dip-diagram-wrap">
            <svg viewBox="0 0 540 190" className="dip-svg">
              {/* Top labels (pins 14..8) */}
              {topPins.map((p, idx) => {
                const px = 75 + idx * 65;
                const fill = pinColor(p.role);
                return (
                  <g key={p.pin}>
                    <rect x={px - 10} y={42} width={20} height={18} rx={2} fill="#cbd5e1" />
                    <text x={px} y={32} textAnchor="middle" fontSize={12} fontWeight={700} fill={fill}>
                      {p.name}
                    </text>
                    <text x={px} y={16} textAnchor="middle" fontSize={10} fill="#94a3b8">
                      Pino {p.pin}
                    </text>
                  </g>
                );
              })}

              {/* IC Body */}
              <rect x={45} y={58} width={450} height={74} rx={6} fill="#18181b" stroke="#3f3f46" strokeWidth={2} />
              {/* Notch on left */}
              <path d="M 45,82 A 13,13 0 0 1 45,108 Z" fill="#3f3f46" />
              <circle cx={66} cy={118} r={4} fill="#52525b" />
              <text x={270} y={96} textAnchor="middle" fontSize={22} fontWeight={700} fontFamily="JetBrains Mono, monospace" fill="#e4e4e7">
                SN74LS{ic.shortName.slice(2)}N ({ic.gateType})
              </text>
              <text x={270} y={116} textAnchor="middle" fontSize={11} fill="#a1a1aa">
                DIP-14 — Encaixe com o chanfro voltado para a ESQUERDA
              </text>

              {/* Bottom labels (pins 1..7) */}
              {botPins.map((p, idx) => {
                const px = 75 + idx * 65;
                const fill = pinColor(p.role);
                return (
                  <g key={p.pin}>
                    <rect x={px - 10} y={130} width={20} height={18} rx={2} fill="#cbd5e1" />
                    <text x={px} y={166} textAnchor="middle" fontSize={12} fontWeight={700} fill={fill}>
                      {p.name}
                    </text>
                    <text x={px} y={182} textAnchor="middle" fontSize={10} fill="#94a3b8">
                      Pino {p.pin}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="ds-grid">
            <div className="ds-truth-box">
              <h4>Tabela Verdade</h4>
              <table className="truth-table">
                <thead>
                  <tr>
                    {table.headers.map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((cell, j) => (
                        <td key={j} className={j === r.length - 1 ? 'out-cell' : ''}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ds-tips-box">
              <h4>Dicas de Bancada</h4>
              <ul>
                <li>
                  <strong>Pino {power.vcc} (VCC):</strong> sempre ligue no barramento vermelho <code>+5V</code>.
                  {selected === '7490' && ' Atenção: no 7490 NÃO é o pino 14!'}
                </li>
                <li>
                  <strong>Pino {power.gnd} (GND):</strong> sempre ligue no barramento azul <code>GND</code>.
                  {selected === '7490' && ' (não é o pino 7)'}
                </li>
                {selected === '7490' ? (
                  <>
                    <li>
                      <strong>Conta na borda de descida (↓):</strong> o clock entra em <code>CKA</code> (pino 14).
                    </li>
                    <li>
                      <strong>Contagem BCD (0 a 9):</strong> ligue <code>QA</code> (pino 12) em <code>CKB</code> (pino 1).
                    </li>
                    <li>
                      <strong>R0 e R9 sem uso:</strong> ligue no <code>GND</code>. Soltos, valem 1 no TTL e o contador fica travado no reset.
                    </li>
                    <li>
                      <strong>Contar até N:</strong> ligue nas entradas R0 as saídas que valem 1 quando a contagem chega em N.
                    </li>
                  </>
                ) : selected === '7474' ? (
                  <>
                    <li>
                      <strong>PRE̅ e CLR̅ ativos em LOW:</strong> mantenha em <code>+5V (1)</code> para operação normal pelo clock.
                    </li>
                    <li>
                      <strong>Clock (borda ↑):</strong> use o botão <code>PUL+</code> ou o gerador <code>1Hz</code>.
                    </li>
                  </>
                ) : (
                  <li>
                    <strong>Entradas TTL:</strong> na protoboard real, pinos desconectados flutuam em nível alto (<code>1</code>).
                  </li>
                )}
              </ul>

              {onSelectToPlace && (
                <button
                  className="btn-primary full-width"
                  onClick={() => {
                    onSelectToPlace(selected);
                    onClose();
                  }}
                >
                  Inserir CI {selected} na Protoboard
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
