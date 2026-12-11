import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Sparkles, Star, X } from 'lucide-react';

export const GITHUB_REPO_URL = 'https://github.com/edsonpinho-commits/ed1000b-simulator';

export interface TourStep {
  id: string;
  targetSelector?: string; // CSS selector (e.g. '[data-tour="presets"]'); omit for centered welcome card
  title: string;
  body: string;
  badge?: string;
  ctaGithub?: boolean;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    badge: 'Tour Interativo',
    title: 'Bem-vindo ao Simulador ED-1000B!',
    body: 'Vamos fazer um tour rápido mostrando onde fica cada ferramenta do site: como mudar a cor do fio, trocar um CI queimado, ver a tabela verdade, exportar o esquemático e muito mais!',
  },
  {
    id: 'presets',
    targetSelector: '[data-tour="presets"]',
    badge: 'Montagens Prontas',
    title: 'Presets de Bancada',
    body: 'Escolha circuitos prontos aqui! O simulador abre com a "Bancada do Lab (Foto)", mas você também pode carregar o "XOR com 4 NANDs", "Meio Somador", "Contador 2-Bits (7474)" ou a "Bancada Limpa" para começar do zero.',
  },
  {
    id: 'wiring',
    targetSelector: '[data-tour="wiring-tools"]',
    badge: 'Fios & Cores',
    title: 'Fios Jumper, Cores e Estilo Livre/Travado',
    body: 'Escolha a cor do fio na paleta e clique em dois furos/bornes para conectar. Você pode alternar entre "Livre" (fios curvos flexíveis) e "Travado" (fios retos 90° passando pelos corredores entre os furos). Para apagar, clique com o botão direito no fio, use "Remover" (E) ou Ctrl+Z.',
  },
  {
    id: 'ic-tray',
    targetSelector: '[data-tour="ic-tray"]',
    badge: 'CIs & Curto-Circuito',
    title: 'Inserir e Trocar CIs (74xx)',
    body: 'Clique em qualquer CI desta barra para encaixá-lo no vão central da protoboard (e no "?" para abrir o Datasheet). Se você der curto em um CI, ele fica vermelho com fumaça: corrija o fio errado e clique no CI queimado (ou no banner vermelho) para clicar em "Trocar CI".',
  },
  {
    id: 'view-tools',
    targetSelector: '[data-tour="view-tools"]',
    badge: 'Depuração Visual',
    title: 'Pinagem, Sinais, Clock e Som',
    body: 'Ative "Pinagem" para ver o nome de cada pino sobre o CI e "Sinais" para colorir trilhas em vermelho (HI) e azul (LO). Use o botão Pause/Play para congelar os clocks (1Hz/10Hz/100Hz) e o alto-falante para ativar/silenciar o Buzzer.',
  },
  {
    id: 'schematic',
    targetSelector: '[data-tour="schematic-btn"]',
    badge: 'Relatório do Lab',
    title: 'Esquemático Lógico & Tabela Verdade',
    body: 'Clique aqui para gerar automaticamente o diagrama de portas lógicas (padrão livro) a partir da sua protoboard, conferir a Tabela Verdade + Expressão Booleana e exportar em PNG, SVG ou copiar em Markdown!',
  },
  {
    id: 'files',
    targetSelector: '[data-tour="files-tools"]',
    badge: 'Datasheets & Arquivos',
    title: 'Datasheets e Salvar/Carregar JSON',
    body: 'Em "Datasheets" você consulta a pinagem e tabela verdade completa dos CIs do laboratório. Nos ícones ao lado você baixa sua montagem em arquivo .json para continuar depois ou enviar para os colegas.',
  },
  {
    id: 'statusbar',
    targetSelector: '[data-tour="statusbar"]',
    badge: 'Ponta de Prova & Atalhos',
    title: 'Leitura em Tempo Real e Teclado',
    body: 'Passe o mouse em qualquer furo, borne ou pino de CI para medir o nível lógico aqui embaixo (+5V, 0V ou flutuante). Dica: use as teclas 1 a 5 para ligar/desligar as chaves e Barra de Espaço para o Pulser!',
  },
  {
    id: 'github',
    targetSelector: '[data-tour="github-star"]',
    badge: 'Open Source',
    title: 'Apoie o Projeto no GitHub ⭐',
    body: 'Curtiu o simulador? Este projeto é aberto e gratuito para estudantes de Circuitos Digitais. Clique no botão GitHub para conhecer o código e deixar uma estrela ⭐ no repositório!',
    ctaGithub: true,
  },
];

interface GuidedTourProps {
  onClose: () => void;
}

interface SpotlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const GuidedTour: React.FC<GuidedTourProps> = ({ onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [vh, setVh] = useState(() => window.innerHeight);

  const step = TOUR_STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  const measure = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    if (!step.targetSelector) {
      setRect(null);
      return;
    }
    const el = document.querySelector(step.targetSelector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({
      left: Math.max(4, r.left - pad),
      top: Math.max(4, r.top - pad),
      width: r.width + pad * 2,
      height: r.height + pad * 2,
    });
  }, [step.targetSelector]);

  useEffect(() => {
    measure();
    const t = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  // Keyboard navigation inside tour
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (isLast) onClose();
        else setStepIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isFirst) setStepIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFirst, isLast, onClose]);

  // Compute smart tooltip card position + arrow anchor
  const cardWidth = Math.min(390, vw - 32);
  let cardStyle: React.CSSProperties;
  let arrowSide: 'top' | 'bottom' | 'left' | null = null;
  let arrowOffsetPx = cardWidth / 2;

  if (!rect) {
    cardStyle = {
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
      width: cardWidth,
    };
  } else {
    const isInLeftSidebar = rect.left + rect.width <= 320 && vw >= 960;
    const spaceRight = vw - (rect.left + rect.width);

    if (isInLeftSidebar && spaceRight >= cardWidth + 40) {
      // Place cleanly to the right of the left sidebar with a left-pointing arrow!
      arrowSide = 'left';
      const targetCenterY = rect.top + rect.height / 2;
      const estimatedCardH = 230;
      const clampedTop = Math.max(16, Math.min(vh - estimatedCardH - 16, targetCenterY - estimatedCardH / 2));
      arrowOffsetPx = Math.max(26, Math.min(estimatedCardH - 26, targetCenterY - clampedTop));
      cardStyle = {
        left: rect.left + rect.width + 26,
        top: clampedTop,
        width: cardWidth,
      };
    } else {
      const targetCenterX = rect.left + rect.width / 2;
      const clampedLeft = Math.max(16, Math.min(vw - cardWidth - 16, targetCenterX - cardWidth / 2));
      arrowOffsetPx = Math.max(26, Math.min(cardWidth - 26, targetCenterX - clampedLeft));

      const spaceBelow = vh - (rect.top + rect.height);
      const placeAbove = spaceBelow < 235 && rect.top > 220;

      if (placeAbove) {
        arrowSide = 'bottom';
        cardStyle = {
          left: clampedLeft,
          bottom: vh - rect.top + 26,
          width: cardWidth,
        };
      } else {
        arrowSide = 'top';
        cardStyle = {
          left: clampedLeft,
          top: rect.top + rect.height + 26,
          width: cardWidth,
        };
      }
    }
  }

  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-label="Tutorial do Simulador">
      {/* Dark backdrop (full screen when no target; spotlight cutout when targeting an element) */}
      {!rect ? (
        <div className="tour-dim-full" onClick={onClose} />
      ) : (
        <div
          className="tour-spotlight"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Floating Game-Style Tooltip Card */}
      <div className="tour-card" style={cardStyle}>
        {/* Animated Pointer Arrow */}
        {arrowSide === 'top' && (
          <div className="tour-arrow arrow-up" style={{ left: arrowOffsetPx }}>
            <svg width="26" height="24" viewBox="0 0 26 24">
              <path
                d="M13 1 L24 14 L17 14 L17 23 L9 23 L9 14 L2 14 Z"
                fill="#38bdf8"
                stroke="#0f172a"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
        {arrowSide === 'bottom' && (
          <div className="tour-arrow arrow-down" style={{ left: arrowOffsetPx }}>
            <svg width="26" height="24" viewBox="0 0 26 24">
              <path
                d="M13 23 L24 10 L17 10 L17 1 L9 1 L9 10 L2 10 Z"
                fill="#38bdf8"
                stroke="#0f172a"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
        {arrowSide === 'left' && (
          <div className="tour-arrow arrow-left" style={{ top: arrowOffsetPx }}>
            <svg width="24" height="26" viewBox="0 0 24 26">
              <path
                d="M1 13 L14 2 L14 9 L23 9 L23 17 L14 17 L14 24 Z"
                fill="#38bdf8"
                stroke="#0f172a"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        <div className="tour-card-head">
          <div className="tour-badge">
            <Sparkles size={13} />
            <span>{step.badge ?? 'Dica'}</span>
          </div>
          <div className="tour-step-counter">
            {stepIdx + 1} / {TOUR_STEPS.length}
            <button className="icon-btn" onClick={onClose} title="Fechar tutorial (Esc)">
              <X size={15} />
            </button>
          </div>
        </div>

        <h3 className="tour-title">{step.title}</h3>
        <p className="tour-body">{step.body}</p>

        {step.ctaGithub && (
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="tour-github-cta"
          >
            <Star size={15} />
            <span>Abrir no GitHub e dar uma Estrela</span>
          </a>
        )}

        {/* Step dots */}
        <div className="tour-dots">
          {TOUR_STEPS.map((s, i) => (
            <button
              key={s.id}
              className={`tour-dot ${i === stepIdx ? 'active' : i < stepIdx ? 'done' : ''}`}
              onClick={() => setStepIdx(i)}
              title={`Passo ${i + 1}: ${s.title}`}
            />
          ))}
        </div>

        <div className="tour-footer">
          <button className="tour-skip-btn" onClick={onClose}>
            Pular tutorial
          </button>

          <div className="tour-nav">
            {!isFirst && (
              <button className="mini-btn" onClick={() => setStepIdx((i) => i - 1)}>
                <ArrowLeft size={14} /> Voltar
              </button>
            )}
            <button
              className="mini-btn accent"
              onClick={() => (isLast ? onClose() : setStepIdx((i) => i + 1))}
            >
              {isLast ? (
                <>Começar!</>
              ) : (
                <>
                  Próximo <ArrowRight size={14} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
