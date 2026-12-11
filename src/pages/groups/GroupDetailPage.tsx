import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, Megaphone, Pin, Plus, Settings, Trash2, UserMinus, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AsyncView, EmptyState } from '@/components/ui/Feedback';
import { Input, Textarea } from '@/components/ui/Field';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { ChatRoom } from '@/components/chat/ChatRoom';
import { MuteButton } from '@/components/chat/MuteButton';
import { PhotoCropper } from '@/components/ui/PhotoCropper';
import { SearchInput } from '@/components/ui/SearchInput';
import { useAsync } from '@/hooks/useAsync';
import { useAuth } from '@/store/authStore';
import { toast } from '@/store/uiStore';
import { friendlyError } from '@/lib/errors';
import { removeFile } from '@/lib/api/storage';
import { searchPeople, tokenize } from '@/lib/search';
import { listAccepted } from '@/lib/api/connections';
import { listPinned, unpinMessage } from '@/lib/api/chat';
import {
  addGroupMember, createAnnouncement, deleteAnnouncement, deleteGroup, getGroup, joinGroup, leaveGroup,
  listAnnouncements, removeGroupMember, setGroupRole, updateGroup, uploadGroupAvatar,
} from '@/lib/api/groups';
import { formatDateTime, timeAgo } from '@/lib/utils';
import type { GroupRole, MiniProfile } from '@/types/db';
import { useLiveReload } from '@/hooks/useLiveReload';

type Tab = 'chat' | 'members' | 'announcements' | 'pinned';

export default function GroupDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const me = useAuth((s) => s.userId) as string;
  const [tab, setTab] = useState<Tab>('chat');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [cropFile, setCropFile] = useState<File | null>(null);      // photo being adjusted
  const [avatarBlob, setAvatarBlob] = useState<Blob | null>(null);   // adjusted photo, uploaded on Save
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [removing, setRemoving] = useState<MiniProfile | null>(null);   // member waiting for "remove?" confirmation
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [leavingOpen, setLeavingOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [joining, setJoining] = useState(false);
  const [busyMember, setBusyMember] = useState<string | null>(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [addQuery, setAddQuery] = useState('');

  useEffect(() => {
    if (!avatarBlob) { setAvatarPreview(null); return; }
    const u = URL.createObjectURL(avatarBlob);
    setAvatarPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [avatarBlob]);

  const state = useAsync(async () => {
    const data = await getGroup(id);
    if (!data) return null;
    const [announcements, pinned, connections] = await Promise.all([
      listAnnouncements(id),
      listPinned(id),
      listAccepted(),
    ]);
    return { ...data, announcements, pinned, connections };
  }, [id]);
  useLiveReload(state.reload, { tables: ['groups', 'group_members', 'announcements', 'pinned_messages'] });

  const group = state.data?.group;
  const role = state.data?.role ?? null;
  const members = state.data?.members ?? [];
  const memberTokens = tokenize(memberQuery);
  const memberRows = searchPeople(members, memberQuery, (m) => m.person);
  const addable = (state.data?.connections ?? []).filter((c) => c.person && !members.some((m) => m.user_id === c.person!.id));
  const addRows = searchPeople(addable, addQuery, (c) => c.person);
  const announcements = state.data?.announcements ?? [];
  const pinned = state.data?.pinned ?? [];
  const canManage = role === 'owner' || role === 'admin';

  const openSettings = () => {
    if (!group) return;
    setName(group.name);
    setDescription(group.description ?? '');
    setCropFile(null);
    setAvatarBlob(null);
    setRemoveAvatar(false);
    setSettingsOpen(true);
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setSaving(true);
    try {
      let avatarPath = removeAvatar ? null : group.avatar_path;
      if (avatarBlob) avatarPath = await uploadGroupAvatar(avatarBlob);
      await updateGroup(group.id, { name: name.trim(), description: description.trim() || null, avatar_path: avatarPath });
      if (group.avatar_path && group.avatar_path !== avatarPath) void removeFile('avatars', group.avatar_path); // free the old photo's storage
      toast.success('Group updated.');
      setSettingsOpen(false);
      await state.reload();
    } catch (err) { toast.error(friendlyError(err)); }
    finally { setSaving(false); }
  };

  const join = async () => {
    if (!group) return;
    setJoining(true);
    try { await joinGroup(group.id); toast.success(`Joined ${group.name}.`); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setJoining(false); }
  };

  const leave = async () => {
    if (!group) return;
    setLeaving(true);
    try { await leaveGroup(group.id); toast.success('You left the group.'); setLeavingOpen(false); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setLeaving(false); }
  };

  const removeGroup = async () => {
    if (!group) return;
    setDeleting(true);
    try { await deleteGroup(group.id); toast.success('Group deleted.'); navigate('/groups', { replace: true }); }
    catch (e) { toast.error(friendlyError(e)); setDeleting(false); }
  };

  const addMember = async (person: MiniProfile) => {
    if (!group) return;
    setBusyMember(person.id);
    try { await addGroupMember(group.id, person.id); toast.success(`${person.full_name} added.`); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setBusyMember(null); }
  };

  const removeMember = async (person: MiniProfile) => {
    if (!group) return;
    setBusyMember(person.id);
    try { await removeGroupMember(group.id, person.id); toast.success(`${person.full_name} removed.`); setRemoving(null); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setBusyMember(null); }
  };

  const changeRole = async (person: MiniProfile, next: GroupRole) => {
    if (!group) return;
    setBusyMember(person.id);
    try { await setGroupRole(group.id, person.id, next === 'admin' ? 'admin' : 'member'); toast.success('Role updated.'); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
    finally { setBusyMember(null); }
  };

  const postAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!group) return;
    setAnnouncementBusy(true);
    try {
      await createAnnouncement(group.id, announcementTitle, announcementBody);
      setAnnouncementTitle('');
      setAnnouncementBody('');
      toast.success('Announcement posted.');
      await state.reload();
    } catch (err) { toast.error(friendlyError(err)); }
    finally { setAnnouncementBusy(false); }
  };

  const removeAnnouncement = async (announcementId: string) => {
    try { await deleteAnnouncement(announcementId); toast.success('Announcement deleted.'); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
  };

  const removePin = async (pinId: string) => {
    try { await unpinMessage(pinId); toast.success('Message unpinned.'); await state.reload(); }
    catch (e) { toast.error(friendlyError(e)); }
  };

  return (
    <AsyncView loading={state.loading} error={state.error} onRetry={() => void state.reload()} hasData={!!state.data} isEmpty={!state.loading && !state.error && !group}
      empty={<EmptyState icon={<Users className="h-6 w-6" />} title="Group not found" text="It may be private, or it may have been removed." action={<Link to="/groups">Back to groups</Link>} />}>
      {group && (
        <div className="space-y-4">
          <Card className="!p-4">
            <div className="flex flex-wrap items-start gap-3">
              <Link to="/groups" aria-label="Back to groups" className="rounded-2xl p-1.5 text-forest hover:bg-mint/60"><ArrowLeft className="h-5 w-5" aria-hidden="true" /></Link>
              <Avatar path={group.avatar_path} name={group.name} size={64} />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-xl font-bold text-forest sm:text-2xl">{group.name}</h1>
                <p className="text-xs text-muted">{group.member_count} members · {group.visibility === 'public' ? 'Public' : 'Private'}{role ? ` · You are ${role}` : ''}</p>
                {group.description && <p className="mt-1 text-sm text-muted">{group.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {role && <MuteButton conversationId={group.id} />}
                {canManage && <Button variant="secondary" size="sm" onClick={openSettings}><Settings className="h-4 w-4" aria-hidden="true" /> Settings</Button>}
                {role && role !== 'owner' && <Button variant="ghost" size="sm" onClick={() => setLeavingOpen(true)}>Leave</Button>}
                {!role && group.visibility === 'public' && <Button size="sm" loading={joining} onClick={() => void join()}>Join group</Button>}
              </div>
            </div>
          </Card>

          {role ? (
            <>
              <Tabs label="Group sections" value={tab} onChange={(t) => setTab(t as Tab)} tabs={[
                { id: 'chat', label: 'Chat' },
                { id: 'members', label: 'Members', badge: members.length },
                { id: 'announcements', label: 'Announcements', badge: announcements.length },
                { id: 'pinned', label: 'Pinned', badge: pinned.length },
              ]} />

              {tab === 'chat' && (
                <ChatRoom
                  conversationId={group.id}
                  showAuthors
                  canPin={canManage}
                  onPinChanged={() => void state.reload()}
                  className="flex h-[65vh] min-h-[420px] flex-col overflow-hidden !p-0"
                  emptyText="No messages yet. Say hello to the group."
                  header={<div className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm font-semibold text-forest"><Users className="h-4 w-4" aria-hidden="true" /> Group chat</div>}
                />
              )}

              {tab === 'members' && (
                <Card className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-forest">Members</h2>
                    {canManage && <Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" /> Add member</Button>}
                  </div>
                  {members.length > 5 && <SearchInput value={memberQuery} onChange={setMemberQuery} label="Search members" placeholder="Search members" />}
                  {memberTokens.length > 0 && memberRows.length === 0 && <p className="py-4 text-center text-sm text-muted">No member matches “{memberQuery.trim()}”.</p>}
                  <ul className="divide-y divide-line/70">
                    {memberRows.map((m) => m.person && (
                      <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-2">
                        <Link to={`/u/${m.person.username}`}><Avatar path={m.person.avatar_path} name={m.person.full_name} size={38} /></Link>
                        <div className="min-w-0 flex-1"><Link to={`/u/${m.person.username}`} className="block truncate text-sm font-semibold text-forest">{m.person.full_name}</Link><p className="truncate text-xs text-muted">@{m.person.username} · {m.role}</p></div>
                        {role === 'owner' && m.user_id !== me && m.role !== 'owner' && (
                          <div className="flex flex-wrap gap-1">
                            <Button variant="ghost" size="sm" loading={busyMember === m.user_id} onClick={() => void changeRole(m.person!, m.role === 'admin' ? 'member' : 'admin')}>{m.role === 'admin' ? 'Demote' : 'Make admin'}</Button>
                            <Button variant="ghost" size="sm" loading={busyMember === m.user_id} onClick={() => setRemoving(m.person!)}><UserMinus className="h-4 w-4" aria-hidden="true" /> Remove</Button>
                          </div>
                        )}
                        {role === 'admin' && m.role === 'member' && (
                          <Button variant="ghost" size="sm" loading={busyMember === m.user_id} onClick={() => setRemoving(m.person!)}><UserMinus className="h-4 w-4" aria-hidden="true" /> Remove</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {tab === 'announcements' && (
                <Card className="space-y-4">
                  {canManage && (
                    <form onSubmit={postAnnouncement} className="space-y-3 rounded-2xl bg-mint/30 p-3">
                      <h2 className="flex items-center gap-1.5 text-base font-semibold text-forest"><Megaphone className="h-4 w-4" aria-hidden="true" /> New announcement</h2>
                      <Input label="Title" value={announcementTitle} onChange={(e) => setAnnouncementTitle(e.target.value)} maxLength={100} required />
                      <Textarea label="Message" value={announcementBody} onChange={(e) => setAnnouncementBody(e.target.value)} maxLength={1000} required hint={`${announcementBody.length}/1000`} />
                      <Button type="submit" size="sm" loading={announcementBusy}>Post announcement</Button>
                    </form>
                  )}
                  {announcements.length === 0 ? <EmptyState icon={<Megaphone className="h-6 w-6" />} title="No announcements" text="Important updates from group admins will appear here." /> : (
                    <ul className="space-y-2">
                      {announcements.map((a) => (
                        <li key={a.id} className="rounded-2xl border border-line bg-surface/70 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div><h3 className="text-sm font-semibold text-forest">{a.title}</h3><p className="text-xs text-muted">{a.author?.full_name ?? 'Admin'} · {timeAgo(a.created_at)}</p></div>
                            {canManage && <Button variant="ghost" size="sm" onClick={() => void removeAnnouncement(a.id)}>Delete</Button>}
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-sm text-ink/90">{a.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}

              {tab === 'pinned' && (
                <Card className="space-y-3">
                  <h2 className="flex items-center gap-1.5 text-base font-semibold text-forest"><Pin className="h-4 w-4" aria-hidden="true" /> Pinned messages</h2>
                  {pinned.length === 0 ? <EmptyState icon={<Pin className="h-6 w-6" />} title="Nothing pinned" text="Open the group chat and pin an important message." /> : (
                    <ul className="space-y-2">
                      {pinned.map((p) => (
                        <li key={p.pin.id} className="rounded-2xl border border-line bg-surface/70 p-3">
                          <p className="text-xs text-muted">{p.sender?.full_name ?? 'Someone'} · {formatDateTime(p.pin.pinned_at)}</p>
                          <p className="mt-1 whitespace-pre-wrap text-sm text-ink/90">{p.message?.deleted_at ? 'This message was unsent' : p.message?.body ?? 'Attachment'}</p>
                          {canManage && <Button variant="ghost" size="sm" className="mt-1" onClick={() => void removePin(p.pin.id)}>Unpin</Button>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
            </>
          ) : (
            <Card><EmptyState icon={<Users className="h-6 w-6" />} title="This group is private" text="Ask an admin to add you, or join a public group from the Groups page." action={<Link to="/groups"><Button size="sm">Browse groups</Button></Link>} /></Card>
          )}

          <Modal
            open={settingsOpen}
            title={cropFile ? 'Adjust group photo' : 'Group settings'}
            onClose={() => { setCropFile(null); setSettingsOpen(false); }}
            footer={cropFile ? undefined : <><Button variant="ghost" onClick={() => setSettingsOpen(false)}>Cancel</Button><Button type="submit" form="group-settings" loading={saving}>Save</Button></>}
          >
            {cropFile ? (
              <PhotoCropper file={cropFile} onCancel={() => setCropFile(null)} onDone={(blob) => { setAvatarBlob(blob); setRemoveAvatar(false); setCropFile(null); }} />
            ) : (
              <form id="group-settings" onSubmit={saveSettings} className="space-y-4">
                <div className="flex flex-col items-center gap-3">
                  <Avatar src={avatarPreview ?? (removeAvatar ? null : undefined)} path={removeAvatar ? null : group.avatar_path} name={name || group.name} size={104} />
                  <input
                    id="group-avatar" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) setCropFile(f); e.target.value = ''; }}
                  />
                  <div className="flex flex-wrap justify-center gap-2">
                    <label htmlFor="group-avatar" className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-sm font-semibold text-on-brand hover:bg-brand-600 focus-within:ring-2 focus-within:ring-brand">
                      <Camera className="h-4 w-4" aria-hidden="true" /> {avatarPreview || group.avatar_path ? 'Change photo' : 'Add group photo'}
                    </label>
                    {(avatarPreview || (group.avatar_path && !removeAvatar)) && (
                      <Button variant="ghost" onClick={() => { setAvatarBlob(null); setRemoveAvatar(true); }}><Trash2 className="h-4 w-4" aria-hidden="true" /> Remove</Button>
                    )}
                  </div>
                  <p className="text-xs text-muted">JPG, PNG or WebP. You can zoom and move it before saving.</p>
                </div>
                <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
                <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} hint={`${description.length}/300`} />
                {role === 'owner' && (
                  <div className="space-y-2 rounded-2xl border border-danger-ink/40 p-3">
                    <p className="text-sm font-semibold text-danger-ink">Danger zone</p>
                    <p className="text-xs text-muted">Deleting removes the group, all its messages and files for everyone. This cannot be undone.</p>
                    <Button variant="danger" size="sm" onClick={() => { setSettingsOpen(false); setDeleteOpen(true); }}><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete group</Button>
                  </div>
                )}
              </form>
            )}
          </Modal>

          <Modal open={addOpen} title="Add a connection" onClose={() => setAddOpen(false)}>
            {addable.length > 5 && <div className="mb-2"><SearchInput value={addQuery} onChange={setAddQuery} label="Search your connections" placeholder="Search your connections" /></div>}
            <ul className="space-y-1">
              {addRows.map((c) => c.person && (
                <li key={c.id} className="flex items-center gap-3 rounded-xl p-2 hover:bg-mint/40">
                  <Avatar path={c.person.avatar_path} name={c.person.full_name} size={34} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{c.person.full_name}</span><span className="block truncate text-xs text-muted">@{c.person.username}</span></span>
                  <Button size="sm" loading={busyMember === c.person.id} onClick={() => void addMember(c.person!)}>Add</Button>
                </li>
              ))}
            </ul>
            {addable.length === 0 && <p className="py-4 text-center text-sm text-muted">No more connections to add.</p>}
            {addable.length > 0 && addRows.length === 0 && <p className="py-4 text-center text-sm text-muted">No connection matches “{addQuery.trim()}”.</p>}
          </Modal>

          <ConfirmDialog open={!!removing} title={`Remove ${removing?.full_name ?? 'this person'}?`} text="They will lose access to the group and its chat. You can add them back later." confirmLabel="Remove" danger loading={!!removing && busyMember === removing.id} onConfirm={() => removing && void removeMember(removing)} onClose={() => setRemoving(null)} />
          <ConfirmDialog open={deleteOpen} title={`Delete “${group.name}”?`} text="All messages, photos, files, announcements and members of this group will be permanently deleted for everyone. This cannot be undone." confirmLabel="Delete group" danger loading={deleting} onConfirm={() => void removeGroup()} onClose={() => setDeleteOpen(false)} />
          <ConfirmDialog open={leavingOpen} title="Leave this group?" text="You will stop receiving its messages. You can join again if it is public." confirmLabel="Leave" danger loading={leaving} onConfirm={() => void leave()} onClose={() => setLeavingOpen(false)} />
        </div>
      )}
    </AsyncView>
  );
}
