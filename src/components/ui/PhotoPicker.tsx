import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from './Button';
import { validateFile } from '@/lib/api/storage';
import { fileSizeLabel } from '@/lib/utils';

interface Props {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  /** Which storage rules to check the photo against right away. */
  bucket?: 'campus-photos' | 'avatars';
}

/** Big, obvious photo picker: tap the box to choose, see a preview, then Change or Remove. */
export function PhotoPicker({ label, file, onChange, bucket = 'campus-photos' }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = validateFile(bucket, f);
    if (problem) { setError(problem); return; }
    setError(null);
    onChange(f);
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-forest">{label}</p>
      <input
        ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label={label} className="sr-only"
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
      />
      {!file ? (
        <button
          type="button" onClick={() => inputRef.current?.click()}
          className="flex min-h-32 w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-forest/40 bg-surface/60 px-4 py-6 text-center transition-colors hover:bg-mint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-on-brand"><Camera className="h-6 w-6" aria-hidden="true" /></span>
          <span className="text-base font-semibold text-forest">Tap to add a photo</span>
          <span className="text-xs text-muted">JPG, PNG or WebP · max 5 MB</span>
        </button>
      ) : (
        <div className="space-y-2 rounded-2xl border border-forest/30 bg-surface/70 p-2">
          {preview && <img src={preview} alt="Selected photo preview" className="max-h-56 w-full rounded-xl object-cover" />}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted"><ImagePlus className="h-4 w-4 shrink-0 text-forest" aria-hidden="true" /><span className="truncate">{file.name} · {fileSizeLabel(file.size)}</span></p>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Change</Button>
              <Button variant="ghost" size="sm" onClick={() => onChange(null)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Remove</Button>
            </div>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
    </div>
  );
}
