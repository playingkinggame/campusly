import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Copy, Download, FileText, Globe, Lock, LogOut, MessageCircle, RefreshCw, Trash2, UserMinus, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AsyncView, EmptyState, ErrorState } from '@/components/ui/Feedback';
import { ConfirmDialog } from '@/components/ui/Modal';
import { SearchInput } from '@/components/ui/SearchInput';
import { Tabs } from '@/components/ui/Tabs';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { MuteButton } from '@/components/chat/MuteButton';
import { NoteUploader } from '@/components/campus/NoteUploader';
import { useAsync } from '@/hooks/useAsync';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useAuth } from '@/store/authStore';
import { toast } from '@/store/uiStore';
import { friendlyError } from '@/lib/errors';
import {
  deleteStudyNote, deleteStudyRoom, getStudyRoom, getStudyRoomCode, joinPublicStudyRoom, leaveStudyRoom, listStudyNotes,
  listStudyRoomMembers, removeStudyRoomMember, resetStudyRoomCode, studyNoteUrl, uploadStudyNote, type StudyRoomMember,
} from '@/lib/api/campus';
import { searchText, tokenize } from '@/lib/search';
import { formatDateTime } from '@/lib/utils';

type Tab = 'chat' | 'notes' | 'members';

export default function StudyRoomPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const me = useAuth((s) => s.userId) as string;
  const [tab, setTab] = useState<Tab>('chat');
  const state = useAsync(() => getStudyRoom(id), [id]);
  const room = state.data?.room ?? null;
  const role = state.data?.role ?? null;
  const isMember = !!role;
  const isOwner = role === 'owner';

  const notes = useAsync(() => (isMember ? listStudyNotes(id) : Promise.resolve([])), [id, isMember]);
  const members = useAsync(() => (isMember ? listStudyRoomMembers(id) : Promise.resolve([])), [id, isMember]);
  const code = useAsync(() => (isMember && room?.visibility === 'private' ? getStudyRoomCode(id) : Promise.resolve(null)), [id, isMember, room?.visibility]);
  useLiveReload(state.reload, { tables: ['study_rooms'] });
  useLiveReload(notes.reload, { tables: ['study_notes'], enabled: isMember });

  const [uploading, setUploading] = useState(false);
  const [noteQuery, setNoteQuery] = useState('');
  const [joining, setJoining] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<StudyRoomMember | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const allNotes = notes.data ?? [];
  const noteTokens = tokenize(noteQuery);
  const noteRows = searchText(allNotes, noteQuery, (n) => [n.title, n.file_name, n.uploader?.full_name]);

  const join = async () => {
    setJoining(true);
    try { await joinPublicStudyRoom(id); toast.success('Joined the room.'); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setJoining(false); }
  };
  const leave = async () => {
    setBusy(true);
    try { await leaveStudyRoom(id); toast.success('You left the room.'); navigate('/study', { replace: true }); }
    catch (e) { toast.error(friendlyError(e)); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteStudyRoom(id); toast.success('Room deleted.'); navigate('/study', { replace: true }); }
    catch (e) { toast.error(friendlyError(e)); setBusy(false); }
  };
  const removeMember = async () => {
    if (!removing) return;
    setBusy(true);
    try { await removeStudyRoomMember(id, removing.user_id); toast.success(`${removing.person?.full_name ?? 'Member'} removed.`); setRemoving(null); await members.reload(); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const newCode = async () => {
    setBusy(true);
    try { await resetStudyRoomCode(id); toast.success('New code created. The old one no longer works.'); setResetOpen(false); await code.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const copyCode = async () => {
    if (!code.data) return;
    try { await navigator.clipboard.writeText(code.data); toast.success('Code copied.'); }
    catch { toast.error('Could not copy. Select the code and copy it by hand.'); }
  };
  const upload = async (title: string, file: File): Promise<boolean> => {
    setUploading(true);
    try { await uploadStudyNote(id, title, file); toast.success('Note shared.'); await notes.reload(); return true; }
    catch (e) { toast.error(friendlyError(e)); return false; }
    finally { setUploading(false); }
  };
  const download = async (path: string, name: string) => {
    try { window.open(await studyNoteUrl(path, name), '_blank', 'noopener'); }
    catch (e) { toast.error(friendlyError(e)); }
  };

  if (state.loading && !state.data) return <p className="py-10 text-center text-sm text-muted">Loading room…</p>;
  if (state.error) return <ErrorState message={friendlyError(state.error)} onRetry={() => void state.reload()} />;
  if (!room) {
    return (
      <div className="space-y-4">
        <Link to="/study" className="inline-flex items-center gap-1 text-sm font-semibold text-forest"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Study rooms</Link>
        <EmptyState icon={<Lock className="h-6 w-6" />} title="Room not found" text="It may have been deleted, or it is private. If you have a code, use “Join with code” on the Study rooms page." />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link to="/study" className="inline-flex items-center gap-1 text-sm font-semibold text-forest"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Study rooms</Link>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest"><BookOpen className="h-6 w-6" aria-hidden="true" /></span>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-forest sm:text-2xl">{room.name}</h1>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                {room.visibility === 'private' ? <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" aria-hidden="true" /> Private</span> : <span className="inline-flex items-center gap-1"><Globe className="h-3 w-3" aria-hidden="true" /> Public</span>}
                <span>· {room.member_count} member{room.member_count === 1 ? '' : 's'}</span>
                {room.subject && <span>· {room.subject}</span>}
                {isOwner && <span>· You are the owner</span>}
              </p>
            </div>
          </div>
          {isMember && (
            <div className="flex flex-wrap items-center gap-1">
              <MuteButton conversationId={room.id} />
              {isOwner
                ? <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(true)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete</Button>
                : <Button variant="ghost" size="sm" onClick={() => setLeaveOpen(true)}><LogOut className="h-4 w-4" aria-hidden="true" /> Leave</Button>}
            </div>
          )}
        </div>
        {room.description && <p className="text-sm text-muted">{room.description}</p>}

        {isMember && room.visibility === 'private' && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-mint/40 p-3">
            <span className="text-sm font-semibold text-forest">Room code</span>
            <span className="rounded-xl bg-surface px-3 py-1.5 text-lg font-bold tracking-[0.3em] text-forest" aria-label="Room code">{code.data ?? '······'}</span>
            <Button variant="secondary" size="sm" onClick={() => void copyCode()} disabled={!code.data}><Copy className="h-4 w-4" aria-hidden="true" /> Copy</Button>
            {isOwner && <Button variant="ghost" size="sm" onClick={() => setResetOpen(true)}><RefreshCw className="h-4 w-4" aria-hidden="true" /> New code</Button>}
            <p className="w-full text-xs text-muted">Share this code only with people you want in the room.</p>
          </div>
        )}
      </Card>

      {!isMember ? (
        <Card className="space-y-3 text-center">
          <p className="text-sm text-muted">Join this room to chat and see the shared notes.</p>
          <Button loading={joining} onClick={() => void join()} className="mx-auto">Join room</Button>
        </Card>
      ) : (
        <>
          <Tabs label="Room sections" value={tab} onChange={(t) => setTab(t as Tab)} tabs={[
            { id: 'chat', label: 'Chat' },
            { id: 'notes', label: 'Notes', badge: allNotes.length },
            { id: 'members', label: 'Members', badge: room.member_count },
          ]} />

          {tab === 'chat' && (
            <ChatRoom
              conversationId={room.id}
              showAuthors
              className="flex h-[65vh] min-h-[420px] flex-col overflow-hidden !p-0"
              emptyText="No messages yet. Say hello to your study group."
              header={<div className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm font-semibold text-forest"><MessageCircle className="h-4 w-4" aria-hidden="true" /> Room chat</div>}
            />
          )}

          {tab === 'notes' && (
            <Card className="space-y-4">
              <NoteUploader uploading={uploading} onSubmit={upload} />
              {allNotes.length > 3 && <SearchInput value={noteQuery} onChange={setNoteQuery} label="Search notes" placeholder="Search notes" />}
              <AsyncView loading={notes.loading} error={notes.error} onRetry={() => void notes.reload()} hasData={!!notes.data} isEmpty={noteRows.length === 0}
                empty={noteTokens.length > 0 ? <p className="py-3 text-center text-sm text-muted">No notes match “{noteQuery.trim()}”.</p> : <p className="py-3 text-center text-sm text-muted">No notes shared yet.</p>}>
                <ul className="space-y-2">
                  {noteRows.map((note) => (
                    <li key={note.id} className="flex items-center gap-2 rounded-2xl border border-line p-2">
                      <FileText className="h-5 w-5 shrink-0 text-forest" aria-hidden="true" />
                      <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-forest">{note.title}</p><p className="truncate text-xs text-muted">{note.uploader?.full_name ?? 'Someone'} · {formatDateTime(note.created_at)}</p></div>
                      <Button variant="ghost" size="sm" onClick={() => void download(note.file_path, note.file_name ?? note.title)} aria-label={`Download ${note.title}`}><Download className="h-4 w-4" aria-hidden="true" /></Button>
                      {(note.uploader_id === me || isOwner) && <Button variant="ghost" size="sm" onClick={async () => { try { await deleteStudyNote(note.id); await notes.reload(); } catch (e) { toast.error(friendlyError(e)); } }}>Delete</Button>}
                    </li>
                  ))}
                </ul>
              </AsyncView>
            </Card>
          )}

          {tab === 'members' && (
            <Card className="space-y-3">
              <h2 className="flex items-center gap-1.5 text-base font-semibold text-forest"><Users className="h-4 w-4" aria-hidden="true" /> Members</h2>
              <ul className="divide-y divide-line/70">
                {(members.data ?? []).map((m) => m.person && (
                  <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-2">
                    <Link to={`/u/${m.person.username}`}><Avatar path={m.person.avatar_path} name={m.person.full_name} size={38} /></Link>
                    <div className="min-w-0 flex-1"><Link to={`/u/${m.person.username}`} className="block truncate text-sm font-semibold text-forest">{m.person.full_name}</Link><p className="truncate text-xs text-muted">@{m.person.username} · {m.role}</p></div>
                    {isOwner && m.user_id !== me && m.role !== 'owner' && <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}><UserMinus className="h-4 w-4" aria-hidden="true" /> Remove</Button>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      <ConfirmDialog open={leaveOpen} title="Leave this room?" text={room.visibility === 'private' ? 'You will need the code again to rejoin.' : 'You can join again any time.'} confirmLabel="Leave" danger loading={busy} onConfirm={() => void leave()} onClose={() => setLeaveOpen(false)} />
      <ConfirmDialog open={deleteOpen} title={`Delete “${room.name}”?`} text="The chat, all shared notes and the member list will be permanently deleted for everyone. This cannot be undone." confirmLabel="Delete room" danger loading={busy} onConfirm={() => void remove()} onClose={() => setDeleteOpen(false)} />
      <ConfirmDialog open={!!removing} title={`Remove ${removing?.person?.full_name ?? 'this person'}?`} text="They will lose access to the chat and notes." confirmLabel="Remove" danger loading={busy} onConfirm={() => void removeMember()} onClose={() => setRemoving(null)} />
      <ConfirmDialog open={resetOpen} title="Create a new code?" text="The old code stops working straight away. People already in the room stay in." confirmLabel="New code" loading={busy} onConfirm={() => void newCode()} onClose={() => setResetOpen(false)} />
    </div>
  );
}
