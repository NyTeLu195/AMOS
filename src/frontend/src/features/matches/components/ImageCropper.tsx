import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Smallest selection accepted, in screen pixels. */
const MIN_SIZE = 16;

/**
 * Drag a rectangle over an image and keep only that part (original resolution, PNG). Dragging inside the selection
 * moves it; dragging elsewhere draws a new one.
 */
export function ImageCropper({ file, onCancel, onApply }: { file: Blob; onCancel: () => void; onApply: (cropped: Blob) => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ mode: 'draw' | 'move'; startX: number; startY: number; origin: Rect | null } | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const point = (e: PointerEvent) => {
    const box = imgRef.current!.getBoundingClientRect();
    return { x: Math.min(Math.max(e.clientX - box.left, 0), box.width), y: Math.min(Math.max(e.clientY - box.top, 0), box.height), box };
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!imgRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const { x, y } = point(e);
    const inside = rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    drag.current = { mode: inside ? 'move' : 'draw', startX: x, startY: y, origin: rect };
    if (!inside) setRect({ x, y, w: 0, h: 0 });
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !imgRef.current) return;
    const { x, y, box } = point(e);
    if (d.mode === 'draw') {
      setRect({ x: Math.min(d.startX, x), y: Math.min(d.startY, y), w: Math.abs(x - d.startX), h: Math.abs(y - d.startY) });
    } else if (d.origin) {
      const o = d.origin;
      setRect({
        ...o,
        x: Math.min(Math.max(o.x + x - d.startX, 0), box.width - o.w),
        y: Math.min(Math.max(o.y + y - d.startY, 0), box.height - o.h),
      });
    }
  };

  const onUp = () => {
    drag.current = null;
    setRect((r) => (r && (r.w < MIN_SIZE || r.h < MIN_SIZE) ? null : r));
  };

  const apply = async () => {
    const img = imgRef.current;
    if (!img || !rect) return;
    setBusy(true);
    try {
      const scale = img.naturalWidth / img.getBoundingClientRect().width;
      const sx = Math.round(rect.x * scale);
      const sy = Math.round(rect.y * scale);
      const sw = Math.min(Math.round(rect.w * scale), img.naturalWidth - sx);
      const sh = Math.min(Math.round(rect.h * scale), img.naturalHeight - sy);
      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      canvas.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) onApply(blob);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="img-crop">
      <div className="field__hint">{t('matches.banCheck.cropHint')}</div>
      <div className="img-crop__stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {url && <img ref={imgRef} src={url} alt="" draggable={false} />}
        {rect && (
          <div className="img-crop__sel" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
            <span className="img-crop__size">
              {imgRef.current
                ? `${Math.round((rect.w * imgRef.current.naturalWidth) / imgRef.current.getBoundingClientRect().width)} × ${Math.round(
                    (rect.h * imgRef.current.naturalHeight) / imgRef.current.getBoundingClientRect().height,
                  )}`
                : ''}
            </span>
          </div>
        )}
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" variant="ghost" icon="refresh" onClick={() => setRect(null)} disabled={busy || !rect}>
          {t('matches.banCheck.cropReset')}
        </Button>
        <Button size="sm" variant="primary" icon="check" onClick={() => void apply()} loading={busy} disabled={!rect}>
          {t('matches.banCheck.cropApply')}
        </Button>
      </div>
    </div>
  );
}
