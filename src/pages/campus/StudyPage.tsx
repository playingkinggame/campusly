import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BookOpen, Globe, KeyRound, Lock, Plus, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { AsyncView, EmptyState } from '@/components/ui/Feedback';
import { NoResults, ResultCount, SearchInput } from '@/components/ui/SearchInput';
import { useAsync } from '@/hooks/useAsync';
import { toast } from '@/store/uiStore';
import { friendlyError } from '@/lib/errors';
import { createStudyRoom, joinPublicStudyRoom, joinStudyRoomByCode, listStudyRooms, type StudyRoomWithCreator } from '@/lib/api/campus';
import { searchText, tokenize } from '@/lib/search';
import { cn, timeAgo } from '@/lib/utils';
import { useLiveReload } from '@/hooks/useLiveReload';

type Section = 'mine' | 'browse';
type Visibility = 'public' | 'private';

export default function StudyPage() {
  const navigate = useNavigate();
  const rooms = useAsync(listStudyRooms, []);
  useLiveReload(rooms.reload, { tables: ['study_rooms'] });
  const [section, setSection] = useState<Section>('mine');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', subject: '', description: '' });
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [saving, setSaving] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState('');
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const all = rooms.data ?? [];
  const mine = all.filter((r) => r.joined);
  const browse = all.filter((r) => !r.joined && r.visibility === 'public');
  const list = section === 'mine' ? mine : browse;
  const tokens = tokenize(query);
  const rows = searchText(list, query, (r) => [r.name, r.subject, r.description, r.creator?.full_name]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const made = await createStudyRoom(form.name, form.subject, form.description, visibility);
      toast.success(visibility === 'private' ? 'Private room created. Share its code from inside the room.' : 'Study room created.');
      setCreateOpen(false); setForm({ name: '', subject: '', description: '' }); setVisibility('public');
      navigate(`/study/${made.id}`);
    } catch (err) { toast.error(friendlyError(err)); }
    finally { setSaving(false); }
  };

  const joinPublic = async (room: StudyRoomWithCreator) => {
    setJoiningId(room.id);
    try { await joinPublicStudyRoom(room.id); toast.success(`Joined ${room.name}.`); navigate(`/study/${room.id}`); }
    catch (err) { toast.error(friendlyError(err)); setJoiningId(null); }
  };

  const joinWithCode = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try { const id = await joinStudyRoomByCode(code); toast.success('Joined the room.'); setCodeOpen(false); setCode(''); navigate(`/study/${id}`); }
    catch (err) { toast.error(friendlyError(err)); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold text-forest sm:text-3xl"><BookOpen className="h-7 w-7" aria-hidden="true" /> Study rooms</h1><p className="text-sm text-muted">Chat and share notes with your study group.</p></div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setCodeOpen(true)}><KeyRound className="h-4 w-4" aria-hidden="true" /> Join with code</Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" /> New room</Button>
        </div>
      </header>

      <Tabs label="Study room sections" value={section} onChange={(t) => { setSection(t as Section); setQuery(''); }} tabs={[
        { id: 'mine', label: 'My rooms', badge: mine.length },
        { id: 'browse', label: 'Browse public' },
      ]} />
      <SearchInput value={query} onChange={setQuery} label="Search study rooms" placeholder="Search rooms by name or subject" />
      <ResultCount n={rows.length} show={tokens.length > 0} />

      <AsyncView loading={rooms.loading} error={rooms.error} onRetry={() => void rooms.reload()} hasData={!!rooms.data} isEmpty={!rooms.loading && !rooms.error && rows.length === 0}
        empty={tokens.length > 0 && list.length > 0 ? <NoResults query={query} onClear={() => setQuery('')} /> : section === 'mine'
          ? <EmptyState icon={<BookOpen className="h-6 w-6" />} title="You are not in any room yet" text="Create a room, browse public rooms, or join a private one with its code." action={<Button size="sm" onClick={() => setCreateOpen(true)}>Create a room</Button>} />
          : <EmptyState icon={<Globe className="h-6 w-6" />} title="No public rooms to join" text="When someone creates a public room, it appears here." />}>
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((room) => (
            <Card key={room.id} className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold text-forest">{room.name}</h2>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {room.subject && <span className="rounded-full bg-mint px-2 py-0.5 text-[10px] font-semibold text-forest">{room.subject}</span>}
                    <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold text-forest">
                      {room.visibility === 'private' ? <Lock className="h-3 w-3" aria-hidden="true" /> : <Globe className="h-3 w-3" aria-hidden="true" />}
                      {room.visibility === 'private' ? 'Private' : 'Public'}
                    </span>
                  </div>
                </div>
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted"><Users className="h-3.5 w-3.5" aria-hidden="true" /> {room.member_count}</span>
              </div>
              {room.description && <p className="line-clamp-2 text-sm text-muted">{room.description}</p>}
              <p className="flex items-center gap-1.5 text-xs text-muted"><Avatar path={room.creator?.avatar_path} name={room.creator?.full_name} size={20} /> {room.creator?.full_name ?? 'A student'} · {timeAgo(room.created_at)}</p>
              {room.joined
                ? <Link to={`/study/${room.id}`} className={cn('mt-auto inline-flex h-10 items-center justify-center rounded-2xl bg-mint text-sm font-semibold text-forest hover:bg-mint/80')}>Open room</Link>
                : <Button size="sm" className="mt-auto" loading={joiningId === room.id} onClick={() => void joinPublic(room)}>Join room</Button>}
            </Card>
          ))}
        </div>
      </AsyncView>

      <Modal open={createOpen} title="New study room" onClose={() => setCreateOpen(false)} footer={<><Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button><Button type="submit" form="study-room-form" loading={saving}>Create room</Button></>}>
        <form id="study-room-form" onSubmit={create} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-forest">Who can join?</legend>
            {([
              { id: 'public', icon: Globe, title: 'Public', text: 'Anyone on Campusly can find and join it.' },
              { id: 'private', icon: Lock, title: 'Private', text: 'Hidden. People join only with a code you share.' },
            ] as const).map((o) => (
              <label key={o.id} className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-3', visibility === o.id ? 'border-brand bg-brand/10' : 'border-line')}>
                <input type="radio" name="visibility" value={o.id} checked={visibility === o.id} onChange={() => setVisibility(o.id)} className="mt-1 accent-brand" />
                <span><span className="flex items-center gap-1.5 text-sm font-semibold text-forest"><o.icon className="h-4 w-4" aria-hidden="true" /> {o.title}</span><span className="block text-xs text-muted">{o.text}</span></span>
              </label>
            ))}
          </fieldset>
          <Input label="Room name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} />
          <Input label="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} maxLength={60} />
          <Textarea label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={400} />
        </form>
      </Modal>

      <Modal open={codeOpen} title="Join with a code" onClose={() => setCodeOpen(false)} footer={<><Button variant="ghost" onClick={() => setCodeOpen(false)}>Cancel</Button><Button type="submit" form="join-code-form" loading={saving} disabled={code.trim().length < 6}>Join room</Button></>}>
        <form id="join-code-form" onSubmit={joinWithCode} className="space-y-3">
          <p className="text-sm text-muted">Ask the room owner for the 6-character code.</p>
          <Input label="Room code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={6} required autoComplete="off" autoCapitalize="characters" placeholder="e.g. K7M2QX" className="text-center text-lg font-bold tracking-[0.3em]" />
        </form>
      </Modal>
    </div>
  );
}
