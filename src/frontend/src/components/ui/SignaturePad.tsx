import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';

export interface SignaturePadProps {
  /** Called after each stroke with a PNG data URL, or null once cleared. */
  onChange: (dataUrl: string | null) => void;
  label?: string;
  hint?: string;
  /** Shows the "required" state (red border) when nothing is drawn. */
  invalid?: boolean;
  disabled?: boolean;
  /** CSS height of the drawing area in px (width follows the container). */
  height?: number;
}

/**
 * Canvas signature pad (mouse, pen or finger via Pointer Events). Draws at device pixel ratio so the PNG stays sharp
 * when printed; the background is transparent. Used for "Sign for Camp Selection" (ADR-049).
 */
export function SignaturePad({ onChange, label, hint, invalid, disabled, height = 180 }: SignaturePadProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  /** Bounding box of the strokes (CSS px), to crop the exported PNG to the signature itself. */
  const bounds = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  const grow = (p: { x: number; y: number }) => {
    const b = bounds.current;
    bounds.current = b ? { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  };

  /** PNG of the strokes only (plus a small margin), so the signature fills its cell on the report. */
  const exportPng = (canvas: HTMLCanvasElement) => {
    const b = bounds.current;
    if (!b) return canvas.toDataURL('image/png');
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    const pad = 8;
    const sx = Math.max(0, Math.floor((b.x0 - pad) * ratio));
    const sy = Math.max(0, Math.floor((b.y0 - pad) * ratio));
    const sw = Math.min(canvas.width - sx, Math.ceil((b.x1 - b.x0 + pad * 2) * ratio));
    const sh = Math.min(canvas.height - sy, Math.ceil((b.y1 - b.y0 + pad * 2) * ratio));
    const out = document.createElement('canvas');
    out.width = Math.max(1, sw);
    out.height = Math.max(1, sh);
    out.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return out.toDataURL('image/png');
  };

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 2);
    const { width } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#0b1f4d';
    bounds.current = null;
    setEmpty(true);
  }, [height]);

  useEffect(() => {
    setup();
    // Resizing clears a canvas: start over rather than keep a stretched drawing.
    const onResize = () => {
      setup();
      onChange(null);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup]);

  const point = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    grow(p);
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    // A tap leaves a dot.
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  };

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    grow(p);
  };

  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    setEmpty(false);
    onChange(exportPng(e.currentTarget));
  };

  const clear = () => {
    setup();
    onChange(null);
  };

  return (
    <div className={`sig-pad${invalid && empty ? ' sig-pad--invalid' : ''}${disabled ? ' sig-pad--disabled' : ''}`}>
      {(label || !empty) && (
        <div className="sig-pad__head">
          {label && <span className="sig-pad__label">{label}</span>}
          <Button size="sm" variant="ghost" icon="x" onClick={clear} disabled={disabled || empty}>
            {t('ui.signature.clear')}
          </Button>
        </div>
      )}
      <div className="sig-pad__area" style={{ height }}>
        <canvas
          ref={canvasRef}
          className="sig-pad__canvas"
          style={{ height }}
          aria-label={label ?? t('ui.signature.area')}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        {empty && <span className="sig-pad__placeholder">{t('ui.signature.placeholder')}</span>}
        <span className="sig-pad__line" aria-hidden="true" />
      </div>
      {(hint || (invalid && empty)) && (
        <div className={invalid && empty ? 'field__error' : 'subtle'}>{invalid && empty ? t('ui.signature.required') : hint}</div>
      )}
    </div>
  );
}
