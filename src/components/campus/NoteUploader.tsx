import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { CheckCircle2, FileText, UploadCloud, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { validateFile } from '@/lib/api/storage';
import { cn, fileSizeLabel } from '@/lib/utils';

// Only types the server accepts (matches RULES.notes in lib/api/storage.ts).
const ACCEPT = '.pdf,.docx,.pptx,.txt,image/jpeg,image/png,image/webp';

interface Props {
  uploading: boolean;
  onSubmit: (title: string, file: File) => Promise<boolean>; // resolve true on success
}

/** Big tap/drag target for picking a note file + title, with an always-visible Upload button. */
export function NoteUploader({ uploading, onSubmit }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (f: File | null | undefined) => {
    if (!f) return;
    const problem = validateFile('notes', f);
    if (problem) { setError(problem); setFile(null); return; }
    setError(null);
    setFile(f);
    // Auto-fill the title from the file name unless the user already typed one.
    if (!titleTouched || !title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 100));
  };

  const clear = () => { setFile(null); if (inputRef.current) inputRef.current.value = ''; };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault(); setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) { setError('Choose a file first.'); return; }
    if (!title.trim()) { setError('Add a title for your note.'); return; }
    const ok = await onSubmit(title, file);
    if (ok) { clear(); setTitle(''); setTitleTouched(false); setError(null); }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-line bg-mint/30 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-forest">
        <UploadCloud className="h-4 w-4" aria-hidden="true" /> Share a note
      </p>

      {/* The whole box is the button: a <label> wrapping the (visually hidden) file input. */}
      {!file ? (
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex min-h-32 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors',
            'focus-within:ring-2 focus-within:ring-brand',
            dragging ? 'border-brand bg-brand/10' : 'border-forest/40 bg-surface/60 hover:bg-mint/50',
          )}
        >
          <input
            ref={inputRef} type="file" accept={ACCEPT} aria-label="Choose note file"
            onChange={(e) => pick(e.target.files?.[0])}
            className="sr-only"
          />
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-on-brand"><UploadCloud className="h-6 w-6" aria-hidden="true" /></span>
          <span className="text-base font-semibold text-forest">Tap to choose a file</span>
          <span className="text-xs text-muted">
            <span className="hidden sm:inline">or drag &amp; drop here · </span>PDF, DOCX, PPTX, TXT or image · max 10 MB
          </span>
        </label>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-forest/30 bg-surface/70 p-3">
          <FileText className="h-8 w-8 shrink-0 text-forest" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-forest">{file.name}</p>
            <p className="flex items-center gap-1 text-xs text-muted"><CheckCircle2 className="h-3.5 w-3.5 text-forest" aria-hidden="true" /> {fileSizeLabel(file.size)} · ready to upload</p>
          </div>
          <Button variant="ghost" size="sm" onClick={clear} aria-label="Remove selected file"><X className="h-4 w-4" aria-hidden="true" /> Change</Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}

      <Input
        label="Note title" value={title} required maxLength={100} placeholder="e.g. Unit 2 – Pointers"
        onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); }}
      />

      <Button type="submit" size="lg" loading={uploading} disabled={!file || !title.trim()} className="w-full">
        <UploadCloud className="h-5 w-5" aria-hidden="true" /> Upload note
      </Button>
    </form>
  );
}
