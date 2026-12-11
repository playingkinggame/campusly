import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from './Button';

interface Props {
  file: File;
  onCancel: () => void;
  /** Receives the cropped square JPEG (512 x 512). */
  onDone: (blob: Blob) => void;
}

const BOX = 280;   // on-screen crop square (px)
const OUT = 512;   // exported picture size (px)

/** WhatsApp-style photo adjuster: drag to move, slider / +/- / scroll to zoom, circle shows what will be kept. */
export function PhotoCropper({ file, onCancel, onDone }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // image centre, relative to the box centre
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const imgEl = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    const img = new Image();
    img.onload = () => { imgEl.current = img; setNat({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = () => setFailed(true);
    img.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const base = nat ? BOX / Math.min(nat.w, nat.h) : 1; // short side exactly fills the box at zoom 1
  const scale = base * zoom;
  const dispW = nat ? nat.w * scale : BOX;
  const dispH = nat ? nat.h * scale : BOX;

  const clamp = useCallback((p: { x: number; y: number }, w: number, h: number) => {
    const mx = Math.max(0, (w - BOX) / 2);
    const my = Math.max(0, (h - BOX) / 2);
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) };
  }, []);

  const changeZoom = (z: number) => {
    const next = Math.min(4, Math.max(1, z));
    if (nat) setPos((p) => clamp(p, nat.w * base * next, nat.h * base * next));
    setZoom(next);
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, sy: e.clientY, px: pos.x, py: pos.y };
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setPos(clamp({ x: d.px + e.clientX - d.sx, y: d.py + e.clientY - d.sy }, dispW, dispH));
  };
  const onUp = () => { drag.current = null; };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => changeZoom(zoom - e.deltaY * 0.002);

  const done = async () => {
    const img = imgEl.current;
    if (!img || !nat) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUT; canvas.height = OUT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas');
      const r = OUT / BOX;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT, OUT);
      ctx.drawImage(img, (BOX / 2 + pos.x - dispW / 2) * r, (BOX / 2 + pos.y - dispH / 2) * r, dispW * r, dispH * r);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
      if (!blob) throw new Error('export failed');
      onDone(blob);
    } catch { setFailed(true); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-center text-sm text-muted">Drag to move · zoom to fit</p>
      {failed ? <p role="alert" className="text-center text-sm text-danger-ink">This image could not be opened. Try another photo.</p> : (
        <div
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}
          className="relative mx-auto cursor-grab touch-none select-none overflow-hidden rounded-2xl bg-black active:cursor-grabbing"
          style={{ width: BOX, height: BOX }}
        >
          {url && nat && (
            <img
              src={url} alt="Photo being adjusted" draggable={false}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              style={{ width: dispW, height: dispH, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }}
            />
          )}
          {/* circle = what people will see; everything outside is dimmed */}
          <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,0.55)] ring-2 ring-white/80" />
        </div>
      )}
      <div className="mx-auto flex max-w-[280px] items-center gap-2">
        <button type="button" onClick={() => changeZoom(zoom - 0.25)} aria-label="Zoom out" className="rounded-full p-1.5 text-forest hover:bg-mint/60"><Minus className="h-5 w-5" aria-hidden="true" /></button>
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} aria-label="Zoom" className="h-2 flex-1 accent-brand" />
        <button type="button" onClick={() => changeZoom(zoom + 0.25)} aria-label="Zoom in" className="rounded-full p-1.5 text-forest hover:bg-mint/60"><Plus className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={() => void done()} loading={busy} disabled={!nat || failed}>Done</Button>
      </div>
    </div>
  );
}
