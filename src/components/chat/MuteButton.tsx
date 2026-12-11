import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getMuted, setMuted } from '@/lib/api/conversations';
import { toast } from '@/store/uiStore';
import { friendlyError } from '@/lib/errors';

/** Mute / unmute notifications for one chat or group (like WhatsApp). Muted chats stay out of the unread badge. */
export function MuteButton({ conversationId, compact }: { conversationId: string; compact?: boolean }) {
  const [muted, setLocal] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLocal(null);
    getMuted(conversationId).then((m) => { if (alive) setLocal(m); }).catch(() => { if (alive) setLocal(false); });
    return () => { alive = false; };
  }, [conversationId]);

  const toggle = async () => {
    if (muted === null) return;
    const next = !muted;
    setBusy(true);
    setLocal(next); // optimistic
    try {
      await setMuted(conversationId, next);
      toast.success(next ? 'Notifications muted.' : 'Notifications turned on.');
    } catch (e) { setLocal(!next); toast.error(friendlyError(e)); }
    finally { setBusy(false); }
  };

  const Icon = muted ? BellOff : Bell;
  const label = muted ? 'Unmute' : 'Mute';
  return (
    <Button variant="ghost" size="sm" onClick={() => void toggle()} disabled={muted === null || busy} aria-pressed={!!muted} aria-label={`${label} notifications`} title={`${label} notifications`}>
      <Icon className="h-4 w-4" aria-hidden="true" />{!compact && <span>{label}</span>}
    </Button>
  );
}
